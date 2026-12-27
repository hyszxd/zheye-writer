package cn.zheye.writer;

import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import java.util.Set;

final class OfflineSpeech {
    private final MainActivity activity;
    private TextToSpeech tts;
    private boolean ready;
    private int run;
    private String pending;
    OfflineSpeech(MainActivity activity){this.activity=activity;}
    void speak(String id,String text,double rate){
        stop();
        if(text.trim().isEmpty()){activity.reply(id,false,"没有可朗读的文字。");return;}
        pending=id;
        int current=run;
        if(ready){start(current,text,rate);return;}
        if(tts!=null){tts.shutdown();tts=null;}
        tts=new TextToSpeech(activity.getApplicationContext(),status -> activity.runOnUiThread(()->{
            if(run!=current||tts==null)return;
            if(status!=TextToSpeech.SUCCESS){fail("系统语音引擎不可用。");return;}
            try{
                Set<Voice> voices=tts.getVoices();
                Voice best=null;
                if(voices!=null)for(Voice voice:voices){
                    Set<String> features=voice.getFeatures();
                    if(voice.isNetworkConnectionRequired()||!"zh".equals(voice.getLocale().getLanguage())
                        ||(features!=null&&features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)))continue;
                    best=voice;
                    if("CN".equals(voice.getLocale().getCountry()))break;
                }
                if(best==null||tts.setVoice(best)!=TextToSpeech.SUCCESS){fail("请在系统设置中安装离线中文语音。");return;}
                ready=true;start(current,text,rate);
            }catch(RuntimeException e){fail("系统中文朗读不可用。");}
        }));
    }
    private void start(int current,String text,double rate){
        tts.setSpeechRate((float)Math.max(.5,Math.min(rate,2.0)));
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener(){
            @Override public void onStart(String id){}
            @Override public void onDone(String id){
                activity.runOnUiThread(()->{
                    if(run==current&&tts!=null)next(current,text,Integer.parseInt(id));
                });
            }
            @Override public void onError(String id){
                activity.runOnUiThread(()->{
                    if(run==current)fail("系统朗读已中断，请检查离线语音包。");
                });
            }
        });
        next(current,text,0);
    }
    private void next(int current,String text,int at){
        if(at>=text.length()){
            activity.event("speechEnd",null);return;
        }
        int limit=Math.min(at+450,text.length()),end=limit;
        if(limit<text.length()){
            for(int j=limit-1;j>at+30;j--){
                if("。？！\n；，".indexOf(text.charAt(j))!=-1){end=j+1;break;}
            }
            if(Character.isHighSurrogate(text.charAt(end-1)))end--;
        }
        if(tts.speak(text.substring(at,end),TextToSpeech.QUEUE_FLUSH,null,Integer.toString(end))!=TextToSpeech.SUCCESS){
            fail("系统朗读没有启动，请检查离线语音包。");return;
        }
        if(pending!=null){activity.reply(pending,true,true);pending=null;}
    }
    private void fail(String msg){
        if(pending!=null)activity.reply(pending,false,msg);
        else activity.event("warning",msg);
        pending=null;stop();activity.event("speechEnd",null);
    }
    void stop(){
        run++;
        if(tts!=null)tts.stop();
        if(pending!=null){activity.reply(pending,false,"朗读已停止。");pending=null;}
    }
    void close(){stop();if(tts!=null)tts.shutdown();tts=null;}
}
