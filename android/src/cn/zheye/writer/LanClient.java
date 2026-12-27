package cn.zheye.writer;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.SystemClock;

import org.json.JSONObject;
import java.io.IOException;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.Proxy;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/** A one-use invitation. Credentials and the PC's certificate digest never leave memory. */
final class LanClient {
    private static final Pattern PAIR=Pattern.compile(
        "ZYE1\\|([0-9]{1,3}(?:\\.[0-9]{1,3}){3})\\|([1-9][0-9]{0,4})\\|(send|receive)\\|([a-f0-9]{64})\\|([A-Za-z0-9_-]{32})");
    private final String ip,origin,direction,token,phone;
    private final Network network;
    private final SSLContext tls;
    private final long deadline=SystemClock.elapsedRealtime()+300000;
    private final AtomicReference<HttpsURLConnection> socket=new AtomicReference<>();
    private volatile boolean canceled,consumed,connected;
    private String phrase="";
    private volatile boolean allowed=false;

    static boolean valid(String code){return code!=null&&code.length()<256&&PAIR.matcher(code).matches();}
    private static byte[] bytes(String hex){
        byte[] out=new byte[hex.length()/2];
        for(int i=0;i<out.length;i++)out[i]=(byte)Integer.parseInt(hex.substring(i*2,i*2+2),16);
        return out;
    }
    private static String hex(byte[] bytes){
        StringBuilder s=new StringBuilder();
        for(byte b:bytes)s.append(Character.forDigit((b >>> 4)&15,16)).append(Character.forDigit(b&15,16));
        return s.toString();
    }
    private static int ipInt(byte[] parts){
        int out=0;
        for(byte b:parts)out=(out<<8)|(b&255);
        return out;
    }
    // No DNS, gateway probing, route discovery or mobile-data fallback.
    private static Network getLocalNetwork(Context context,String ip)throws IOException{
        String[] fields=ip.split("\\.");
        byte[] parts=new byte[4];
        for(int i=0;i<4;i++){
            int n=Integer.parseInt(fields[i]);
            if(n>255||!String.valueOf(n).equals(fields[i]))throw new IOException("二维码中的地址不正确。");
            parts[i]=(byte)n;
        }
        int a=parts[0]&255,b=parts[1]&255;
        if(!(a==10||(a==172&&b>=16&&b<=31)||(a==192&&b==168)))
            throw new IOException("只支持局域网私有 IPv4 地址。");
        int host=ipInt(parts);
        ConnectivityManager cm=(ConnectivityManager)context.getSystemService(Context.CONNECTIVITY_SERVICE);
        for(Network network:cm.getAllNetworks()){
            NetworkCapabilities c=cm.getNetworkCapabilities(network);
            if(c==null||!(c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)||c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))
                ||c.hasTransport(NetworkCapabilities.TRANSPORT_VPN))continue;
            LinkProperties link=cm.getLinkProperties(network);
            if(link==null)continue;
            for(LinkAddress address:link.getLinkAddresses()){
                if(!(address.getAddress() instanceof Inet4Address))continue;
                int prefix=address.getPrefixLength();
                if(prefix<=0||prefix>=32)continue;
                int mask=-1<<(32-prefix),mine=ipInt(address.getAddress().getAddress());
                if(host!=mine&&(mine&mask)==(host&mask)&&(host&~mask)!=0&&(host&~mask)!=~mask)return network;
            }
        }
        throw new IOException("请把手机和电脑连到同一个 Wi-Fi，再核对电脑选择的网卡。");
    }

    LanClient(Context context,String code)throws Exception{
        if(!valid(code))throw new IOException("请扫描或粘贴电脑上生成的完整配对码。");
        Matcher m=PAIR.matcher(code);
        if(!m.matches())throw new IOException("配对码无效。");
        ip=m.group(1);
        int port=Integer.parseInt(m.group(2));
        if(port>65535||port<1024)throw new IOException("配对端口无效。");
        direction=m.group(3);
        final byte[] expected=bytes(m.group(4));
        token=m.group(5);
        origin="https://"+ip+":"+port;
        network=getLocalNetwork(context,ip);
        byte[] id=new byte[16];new SecureRandom().nextBytes(id);phone=hex(id);
        tls=SSLContext.getInstance("TLS");
        // The out-of-band QR code is the trust anchor for this ephemeral, self-signed
        // server. Use the ordinary HTTPS IP subjectAltName check as well.
        tls.init(null,new TrustManager[]{new X509TrustManager(){
            public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
            public void checkClientTrusted(X509Certificate[] x,String k)throws CertificateException{
                throw new CertificateException("Client certificate not supported");
            }
            public void checkServerTrusted(X509Certificate[] chain,String k)throws CertificateException{
                try{
                    if(chain==null||chain.length==0)throw new CertificateException("Missing certificate");
                    chain[0].checkValidity();
                    byte[] actual=MessageDigest.getInstance("SHA-256").digest(chain[0].getEncoded());
                    if(!MessageDigest.isEqual(expected,actual))throw new CertificateException("Server fingerprint mismatch");
                }catch(Exception ex){throw new CertificateException("Invitation certificate rejected",ex);}
            }
        }},null);
    }
    private boolean expired(){return SystemClock.elapsedRealtime()>deadline;}
    private byte[] request(String path,byte[] body)throws Exception{
        final boolean closing="/cancel".equals(path);
        final boolean transfer="/book".equals(path);
        if(expired()||(canceled&&!closing))throw new IOException("本次配对已结束，请重新扫码。");
        HttpsURLConnection conn=(HttpsURLConnection)network.openConnection(new URL(origin+path),Proxy.NO_PROXY);
        if(!closing)socket.set(conn);
        try{
            if(canceled&&!closing)throw new IOException("本次配对已结束。");
            conn.setSSLSocketFactory(tls.getSocketFactory());
            conn.setInstanceFollowRedirects(false);conn.setUseCaches(false);
            conn.setConnectTimeout(closing?1600:8000);conn.setReadTimeout(closing?1600:transfer?60000:10000);
            conn.setRequestProperty("Authorization","Bearer "+token);
            conn.setRequestProperty("X-Zheye-Client",phone);
            conn.setRequestProperty("Accept-Encoding","identity");
            conn.setRequestProperty("Connection","close");
            if(body!=null){
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type",transfer?"application/octet-stream":"application/json");
                conn.setFixedLengthStreamingMode(body.length);
                try(OutputStream target=conn.getOutputStream()){
                    for(int pos=0;pos<body.length;pos+=65536){
                        if(canceled&&!closing)throw new IOException("已取消同步。");
                        target.write(body,pos,Math.min(65536,body.length-pos));
                    }
                }
            }
            final int status=conn.getResponseCode();
            if(status!=200){
                if(status==401||status==403)throw new IOException("配对未授权，请在电脑端确认。");
                if(status==409||status==410)throw new IOException("该配对码已被使用或已过期，请重新开始。");
                throw new IOException("电脑未完成请求（HTTP "+status+"），请重新尝试。");
            }
            int limit=transfer&&body==null?Books.MAX:65536;
            if(conn.getContentLengthLong()>limit)throw new IOException("传输内容过大。");
            return Books.read(conn.getInputStream(),limit);
        }catch(javax.net.ssl.SSLException e){
            throw new IOException("无法验证电脑身份，请检查设备时间并重新扫码。");
        }catch(java.net.SocketTimeoutException e){
            throw new IOException("等待超时，请保持电脑和手机在同一网络，重新配对。");
        }catch(java.net.SocketException e){
            throw new IOException("连接中断，请确认电脑仍在等待同步，并检查防火墙或访客网络隔离。");
        }finally{
            socket.compareAndSet(conn,null);
            conn.disconnect();
        }
    }

    private JSONObject check(byte[] response)throws Exception{
        JSONObject state=new JSONObject(new String(response,StandardCharsets.UTF_8));
        String phase=state.getString("phase"),next=state.getString("phrase");
        if(!(phase.equals("confirm")||phase.equals("approved"))||!direction.equals(state.getString("direction"))||
            !next.matches("[0-9]{6}")||(!phrase.isEmpty()&&!phrase.equals(next)))
            throw new IOException("配对信息已改变，请重新扫码。");
        if(expired()||canceled)throw new IOException("本次配对已结束。");
        phrase=next;
        allowed=phase.equals("approved");
        return new JSONObject().put("phase",phase).put("phrase",phrase).put("expires",state.getLong("expires"))
            .put("direction",direction).put("ip",ip);
    }

    JSONObject hello(String device)throws Exception{
        if(device==null||device.trim().isEmpty())device="安卓手机";
        device=device.replaceAll("\\p{Cntrl}","").trim();
        if(device.length()>24)device=device.substring(0,24);
        byte[] data=new JSONObject().put("device",device).toString().getBytes(StandardCharsets.UTF_8);
        JSONObject result=check(request("/hello",data));
        connected=true;
        return result;
    }

    JSONObject state()throws Exception{
        if(!connected||consumed)throw new IOException("请先配对。");
        return check(request("/state",null));
    }

    JSONObject transfer(JSONObject args)throws Exception{
        if(!connected||!allowed||consumed||canceled||expired())throw new IOException("请在电脑上核对六位码并允许本次传输。");
        consumed=true;
        if("send".equals(direction)){
            byte[] received=request("/book",null);
            if(canceled)throw new IOException("已取消同步。");
            return new JSONObject().put("book",Books.unwrap(received));
        }
        byte[] payload=Books.wrap(args.getJSONObject("book"));
        JSONObject ack=new JSONObject(new String(request("/book",payload),StandardCharsets.UTF_8));
        if(!"received".equals(ack.getString("phase"))||canceled)throw new IOException("电脑尚未确认接收，请检查电脑端。");
        return new JSONObject().put("sent",true);
    }
    void cancel(){
        canceled=true;
        HttpsURLConnection live=socket.getAndSet(null);
        if(live!=null)live.disconnect();
    }
    void informCancel(){
        if(connected&&!consumed&&!expired())try{request("/cancel",new byte[0]);}catch(Exception ignored){}
    }
}
