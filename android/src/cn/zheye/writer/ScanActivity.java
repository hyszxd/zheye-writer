package cn.zheye.writer;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.SurfaceTexture;
import android.hardware.Camera;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.TextureView;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.TextView;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** QR frames are decoded in memory, without storing photographs. */
@SuppressWarnings("deprecation")
public final class ScanActivity extends Activity implements TextureView.SurfaceTextureListener {
    private final ExecutorService decoder=Executors.newSingleThreadExecutor();
    private final Handler ui=new Handler(Looper.getMainLooper());
    private Camera camera;
    private TextureView texture;
    private TextView hint;
    private boolean resumed,completed;
    private int dp(float n){return Math.round(n*getResources().getDisplayMetrics().density);}
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON|WindowManager.LayoutParams.FLAG_SECURE);
        FrameLayout frame=new FrameLayout(this);
        frame.setBackgroundColor(Color.rgb(14,38,35));
        texture=new TextureView(this);
        frame.addView(texture,new FrameLayout.LayoutParams(-1,-1,Gravity.CENTER));
        texture.setSurfaceTextureListener(this);
        hint=new TextView(this);
        hint.setTextColor(Color.WHITE);
        hint.setBackgroundColor(Color.argb(180,10,29,27));
        hint.setText("扫描电脑「手机互传」里的二维码");
        hint.setTextSize(17);
        hint.setGravity(Gravity.CENTER);
        hint.setPadding(dp(18),dp(52),dp(18),dp(20));
        frame.addView(hint,new FrameLayout.LayoutParams(-1,-2,Gravity.TOP));
        Button back=new Button(this);
        back.setText("返回手动输入");
        back.setTextColor(Color.WHITE);
        back.setBackgroundColor(Color.rgb(25,119,97));
        back.setOnClickListener(v->finish());
        FrameLayout.LayoutParams params=new FrameLayout.LayoutParams(dp(205),dp(50),Gravity.BOTTOM|Gravity.CENTER_HORIZONTAL);
        params.bottomMargin=dp(62);
        frame.addView(back,params);
        setContentView(frame);
    }
    @Override protected void onResume(){super.onResume();resumed=true;open();}
    @Override protected void onPause(){resumed=false;close();super.onPause();}
    @Override protected void onDestroy(){ui.removeCallbacksAndMessages(null);decoder.shutdownNow();super.onDestroy();}
    @Override public void onSurfaceTextureAvailable(SurfaceTexture s,int width,int height){open();}
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture s,int width,int height){}
    @Override public void onSurfaceTextureUpdated(SurfaceTexture s){}
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture s){close();return true;}

    private void open(){
        if(!resumed||camera!=null||!texture.isAvailable()||completed)return;
        try{
            Camera.CameraInfo info=new Camera.CameraInfo();
            int index=0;
            for(int i=0;i<Camera.getNumberOfCameras();i++){
                Camera.getCameraInfo(i,info);
                if(info.facing==Camera.CameraInfo.CAMERA_FACING_BACK){index=i;break;}
            }
            Camera.getCameraInfo(index,info);
            camera=Camera.open(index);
            Camera.Parameters p=camera.getParameters();
            Camera.Size best=null;
            for(Camera.Size s:p.getSupportedPreviewSizes()){
                if(s.width>1440||s.height>1440)continue;
                if(best==null||s.width*s.height>best.width*best.height)best=s;
            }
            if(best!=null)p.setPreviewSize(best.width,best.height);
            if(p.getSupportedFocusModes().contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))
                p.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
            p.setPreviewFormat(android.graphics.ImageFormat.NV21);
            camera.setParameters(p);
            int deg=getWindowManager().getDefaultDisplay().getRotation()*90;
            int rot=info.facing==Camera.CameraInfo.CAMERA_FACING_FRONT?
                (360-((info.orientation+deg)%360))%360:(info.orientation-deg+360)%360;
            camera.setDisplayOrientation(rot);
            Camera.Size size=camera.getParameters().getPreviewSize();
            float ratio=rot%180==90?(float)size.height/size.width:(float)size.width/size.height;
            int maxW=texture.getWidth(),maxH=texture.getHeight();
            int width=Math.min(maxW,Math.round(maxH*ratio));
            texture.setLayoutParams(new FrameLayout.LayoutParams(width,Math.round(width/ratio),Gravity.CENTER));
            camera.setPreviewTexture(texture.getSurfaceTexture());
            camera.startPreview();
            capture(camera);
        }catch(Exception failure){
            close();
            setResult(RESULT_CANCELED,new Intent().putExtra("message","相机不可用，可以粘贴电脑配对码。"));
            finish();
        }
    }
    private void capture(Camera current){
        if(camera!=current||completed||!resumed)return;
        try{
            current.setOneShotPreviewCallback((data,cam)->{
                if(current!=camera||completed||!resumed)return;
                Camera.Size size=cam.getParameters().getPreviewSize();
                decoder.execute(()->{
                    String qr=null;
                    try{
                        PlanarYUVLuminanceSource src=new PlanarYUVLuminanceSource(data,size.width,size.height,0,0,size.width,size.height,false);
                        qr=new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(src))).getText();
                    }catch(Exception ignored){}
                    final String value=qr;
                    ui.post(()->{
                        if(current!=camera||completed||!resumed)return;
                        if(LanClient.valid(value)){
                            completed=true;
                            setResult(RESULT_OK,new Intent().putExtra("code",value));
                            finish();
                        }else{
                            if(value!=null)hint.setText("请使用电脑端生成的互传二维码");
                            ui.postDelayed(()->capture(current),110);
                        }
                    });
                });
            });
        }catch(RuntimeException ignored){close();finish();}
    }
    private void close(){
        Camera cam=camera;
        camera=null;
        if(cam==null)return;
        try{cam.setPreviewCallback(null);cam.stopPreview();}catch(RuntimeException ignored){}
        cam.release();
    }
}
