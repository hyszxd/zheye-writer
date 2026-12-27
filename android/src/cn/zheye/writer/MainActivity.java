package cn.zheye.writer;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

public final class MainActivity extends Activity {
    private static final String HOST="appassets.androidplatform.net";
    private static final String HOME="https://"+HOST+"/index.html";
    private static final String CSP="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; worker-src 'none'";
    private static final int OPEN=11,SAVE=12,SCAN=13;
    private final ExecutorService files=Executors.newSingleThreadExecutor();
    private final ExecutorService network=Executors.newSingleThreadExecutor();
    private final ExecutorService cancellation=Executors.newSingleThreadExecutor();
    private final AtomicReference<LanClient> client=new AtomicReference<>();
    private final AtomicInteger generation=new AtomicInteger();
    private WebView editor;
    private Books books;
    private OfflineSpeech speech;
    private String intentId;
    private JSONObject toSave;
    private volatile boolean dead;
    private boolean started;

    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        books=new Books(getNoBackupFilesDir());
        speech=new OfflineSpeech(this);
        FrameLayout frame=new FrameLayout(this);
        int paper=Color.rgb(247,248,246);
        frame.setBackgroundColor(paper);
        editor=new WebView(this);
        editor.setBackgroundColor(paper);
        frame.addView(editor,new FrameLayout.LayoutParams(-1,-1));
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((v,ins)->{
                android.graphics.Insets pad=ins.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.ime()|WindowInsets.Type.displayCutout());
                v.setPadding(pad.left,pad.top,pad.right,pad.bottom);
                return WindowInsets.CONSUMED;
            });
        }else{
            getWindow().setStatusBarColor(paper);
            getWindow().setNavigationBarColor(paper);
            frame.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
        setContentView(frame);
        if(Build.VERSION.SDK_INT>=30){
            WindowInsetsController controller=getWindow().getInsetsController();
            int bars=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if(controller!=null)controller.setSystemBarsAppearance(bars,bars);
        }
        if(Build.VERSION.SDK_INT>=33){
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::handleBack);
        }
        WebSettings settings=editor.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setDomStorageEnabled(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setGeolocationEnabled(false);
        settings.setTextZoom(100);
        editor.setWebViewClient(new LocalPages());
        editor.addJavascriptInterface(new Bridge(),"Native");
        editor.loadUrl(HOME);
        files.execute(()->ShareProvider.clean(this));
    }

    /** Only bundled assets are resolvable. No URL ever falls through to WebView networking. */
    private final class LocalPages extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest req){return true;}
        @Override public boolean shouldOverrideUrlLoading(WebView view,String url){return true;}
        @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest req){
            Uri uri=req.getUrl();
            String path=uri.getPath();
            if("https".equals(uri.getScheme())&&HOST.equals(uri.getAuthority())&&"GET".equals(req.getMethod())
                &&path!=null&&path.matches("/(?:[A-Za-z0-9_-]+/)*[a-zA-Z0-9._-]+\\.(?:html|css|png|jpg|js|svg|woff2|txt)")
                &&!path.contains("..")&&(!req.isForMainFrame()||"/index.html".equals(path))){
                String mime=path.endsWith(".html")?"text/html":path.endsWith(".js")?"text/javascript":
                    path.endsWith(".css")?"text/css":path.endsWith(".svg")?"image/svg+xml":
                    path.endsWith(".jpg")?"image/jpeg":path.endsWith(".png")?"image/png":
                    path.endsWith(".woff2")?"font/woff2":"text/plain";
                try{
                    return new WebResourceResponse(mime,"UTF-8",200,"OK",Collections.singletonMap("Content-Security-Policy",CSP),
                        getAssets().open(path.substring(1)));
                }catch(IOException ignored){}
            }
            return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",null,new ByteArrayInputStream(new byte[0]));
        }
        @Override public void onPageFinished(WebView view,String url){
            if(HOME.equals(url)){
                started=true;
                if(!books.warning().isEmpty())event("warning",books.warning());
            }
        }
    }

    private static String quote(String s){
        return JSONObject.quote(s).replace("\u2028","\\u2028").replace("\u2029","\\u2029");
    }
    void reply(String id,boolean ok,Object payload){
        if(dead||id==null)return;
        String value=payload instanceof String?quote((String)payload):String.valueOf(payload);
        // Treat imported text and object keys as data, including any embedded JS metacharacters.
        String command="window.nativeReply&&window.nativeReply("+quote(id)+","+ok+",JSON.parse("+quote(value)+"))";
        runOnUiThread(()->{if(!dead)editor.evaluateJavascript(command,null);});
    }
    void event(String type,String message){
        if(dead||!started)return;
        String js="window.nativeEvent&&window.nativeEvent("+quote(type)+","+(message==null?"null":quote(message))+")";
        runOnUiThread(()->{if(!dead)editor.evaluateJavascript(js,null);});
    }
    private static String error(Throwable e){
        if(e instanceof JSONException)return "文件格式不兼容或内容不完整。";
        if(e instanceof OutOfMemoryError)return "此文件过大，请在电脑上分卷或先导出纯文本。";
        if(e instanceof IOException&&e.getMessage()!=null&&e.getMessage().matches("(?s).*[一-鿿].*"))return e.getMessage();
        if(e instanceof java.net.UnknownHostException||e instanceof java.net.SocketException)return "无法连接电脑，请检查本机 Wi-Fi。";
        return "操作未能完成，请检查文件、连接或应用权限后重试。";
    }
    private void handleBack(){
        if(!started){finish();return;}
        editor.evaluateJavascript("(typeof window.nativeEvent==='function')?(window.nativeEvent('back',null),true):false",
            result->{if(!"true".equals(result)&&!dead)finish();});
    }
    @Override public void onBackPressed(){handleBack();}
    @Override protected void onPause(){event("pause",null);super.onPause();}
    @Override protected void onResume(){super.onResume();event("resume",null);}
    @Override protected void onDestroy(){
        dead=true;
        cancelLan();
        speech.close();
        network.shutdownNow();files.shutdown();cancellation.shutdown();
        if(editor!=null){
            editor.removeJavascriptInterface("Native");
            ((FrameLayout)editor.getParent()).removeView(editor);
            editor.destroy();
        }
        super.onDestroy();
    }

    private void cancelLan(){
        generation.incrementAndGet();
        LanClient prev=client.getAndSet(null);
        if(prev!=null)cancellation.execute(()->{prev.cancel();prev.informCancel();});
    }
    private void lan(String id,String action,String data){
        if("lanCancel".equals(action)){cancelLan();reply(id,true,true);return;}
        if("lanPair".equals(action))cancelLan();
        int run=generation.get();
        network.execute(()->{
            LanClient current=client.get();
            try{
                if(run!=generation.get()||dead)throw new IOException("配对已结束。");
                JSONObject args=new JSONObject(data);
                JSONObject response;
                if("lanPair".equals(action)){
                    current=new LanClient(this,args.getString("code").trim());
                    client.set(current);
                    if(run!=generation.get()||dead)throw new IOException("已取消配对。");
                    response=current.hello(args.optString("device","安卓手机"));
                }else{
                    if(current==null)throw new IOException("本次配对已结束，请重新扫码。");
                    if("lanState".equals(action))response=current.state();
                    else if("lanTransfer".equals(action)){
                        response=current.transfer(args);
                        client.compareAndSet(current,null);
                    }else throw new IOException("无法识别同步操作。");
                }
                if(run!=generation.get())throw new IOException("已取消同步。");
                reply(id,true,response);
            }catch(Exception|OutOfMemoryError ex){
                if(current!=null&&client.compareAndSet(current,null))current.cancel();
                reply(id,false,run==generation.get()?error(ex):"已取消同步。");
            }
        });
    }
    private void selectFile(String id,String action,JSONObject params){
        if(intentId!=null){reply(id,false,"请先完成上一个操作。");return;}
        intentId=id;
        try{
            if("scan".equals(action)){
                if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{Manifest.permission.CAMERA},SCAN);
                else startActivityForResult(new Intent(this,ScanActivity.class),SCAN);
                return;
            }
            if("export".equals(action)){
                toSave=params;
                startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("txt".equals(params.optString("format"))?"text/plain":"application/octet-stream")
                    .putExtra(Intent.EXTRA_TITLE,Books.filename(params)),SAVE);
            }else{
                startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("*/*").addCategory(Intent.CATEGORY_OPENABLE),OPEN);
            }
        }catch(Exception e){
            toSave=null;intentId=null;
            reply(id,false,"无法打开系统文件选择器或相机。");
        }
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] grantResults){
        super.onRequestPermissionsResult(request,permissions,grantResults);
        if(request!=SCAN||intentId==null)return;
        if(grantResults.length>0&&grantResults[0]==PackageManager.PERMISSION_GRANTED){
            try{startActivityForResult(new Intent(this,ScanActivity.class),SCAN);return;}catch(Exception ignored){}
        }
        reply(intentId,false,"未获得相机权限，仍可粘贴配对码。");intentId=null;
    }
    private String displayName(Uri uri){
        try(Cursor c=getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){
            if(c!=null&&c.moveToFirst()&&!c.isNull(0))return c.getString(0);
        }catch(Exception ignored){}
        return "导入作品";
    }
    @Override protected void onActivityResult(int request,int result,Intent resultData){
        super.onActivityResult(request,result,resultData);
        final String id=intentId;
        final JSONObject params=toSave;
        intentId=null;toSave=null;
        if(id==null)return;
        if(result!=RESULT_OK||resultData==null){
            String msg=request==SCAN&&resultData!=null?resultData.getStringExtra("message"):null;
            reply(id,false,msg!=null?msg:"已取消。");return;
        }
        if(request==SCAN){reply(id,true,resultData.getStringExtra("code"));return;}
        final Uri uri=resultData.getData();
        if(uri==null||!"content".equals(uri.getScheme())){reply(id,false,"请选择系统文件。");return;}
        files.execute(()->{
            try{
                if(request==SAVE){
                    byte[] bytes=Books.export(params);
                    try(OutputStream out=getContentResolver().openOutputStream(uri,"wt")){
                        if(out==null)throw new IOException("无法写入所选文件。");
                        out.write(bytes);
                    }
                    reply(id,true,true);
                }else reply(id,true,Books.importData(Books.read(getContentResolver().openInputStream(uri),Books.MAX),displayName(uri)));
            }catch(Exception|OutOfMemoryError e){reply(id,false,error(e));}
        });
    }

    public final class Bridge {
        @JavascriptInterface public String load(){
            try{return books.load();}
            catch(OutOfMemoryError e){return "{\"nativeError\":\"内存不足，无法打开书架。请先释放内存。\"}";}
        }
        @JavascriptInterface public String save(String data){
            try{return books.save(data);}
            catch(OutOfMemoryError e){return "内存不足，无法保存。请先导出作品。";}
        }
        @JavascriptInterface public void call(String id,String action,String data){
            if(dead||id==null||action==null)return;
            if(action.startsWith("lan")){lan(id,action,data);return;}
            try{
                if("restorePrevious".equals(action)){
                    files.execute(()->{
                        try{reply(id,true,books.previous());}
                        catch(Exception|OutOfMemoryError ex){reply(id,false,error(ex));}
                    });
                    return;
                }
                JSONObject params=new JSONObject(data);
                if("share".equals(action)){
                    files.execute(()->{
                        try{
                            Intent target=ShareProvider.publish(MainActivity.this,Books.filename(params),Books.export(params));
                            runOnUiThread(()->{
                                try{startActivity(target);reply(id,true,true);}
                                catch(Exception err){reply(id,false,"没有找到可用的分享应用。");}
                            });
                        }catch(Exception|OutOfMemoryError e){reply(id,false,error(e));}
                    });
                    return;
                }
                runOnUiThread(()->{
                    try{
                        switch(action){
                            case "finish":reply(id,true,true);finish();break;
                            case "speak":speech.speak(id,params.getString("text"),params.optDouble("rate",1.0));break;
                            case "stop":speech.stop();reply(id,true,true);break;
                            case "scan":case "export":case "import":selectFile(id,action,params);break;
                            default:reply(id,false,"未知操作。");
                        }
                    }catch(Exception ex){reply(id,false,error(ex));}
                });
            }catch(Exception|OutOfMemoryError e){reply(id,false,error(e));}
        }
    }
}
