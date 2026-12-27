package cn.zheye.writer;

import android.util.AtomicFile;
import android.util.JsonReader;
import android.util.JsonToken;
import org.json.JSONArray;
import org.json.JSONObject;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.Normalizer;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;

final class Books {
    static final int MAX = 128 * 1024 * 1024;
    private static final byte[] HEADER = "ZHEYE-BOOK/1\n".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] PREVIOUS_FORMAT = "MOJIAN-BOOK/1\n".getBytes(StandardCharsets.US_ASCII);
    private static final Charset UTF8 = StandardCharsets.UTF_8;
    private static final Set<String> FIELDS = names("id title author outline notes volumes active updated daily marks events pin outlineTrack outlineHistory styleGuide watchWords proofIgnored relations sessions");
    private static final String[] NOTE_TYPES = {"人物","地点","世界观","伏笔","灵感"};
    private static final String[] MARK_TYPES = {"回头改","下次接着写","书签"};
    private static Set<String> names(String tokens) {
        Set<String> fields = new HashSet<>();
        java.util.Collections.addAll(fields, tokens.split(" "));
        return fields;
    }

    private final AtomicFile main, prior;
    private boolean writable, recovered;
    private String warning = "";

    Books(File dir) {
        main = new AtomicFile(new File(dir, "library"));
        prior = new AtomicFile(new File(dir, "previous"));
    }

    synchronized String warning() { return warning; }

    private static byte[] digest(byte[] bytes, int start) throws Exception {
        MessageDigest d = MessageDigest.getInstance("SHA-256");
        d.update(bytes,start,bytes.length-start);
        return d.digest();
    }

    private static String hex(byte[] bytes) {
        StringBuilder s = new StringBuilder();
        for(byte b:bytes) s.append(Character.forDigit((b >>> 4) & 15,16)).append(Character.forDigit(b & 15,16));
        return s.toString();
    }

    private static String checked(byte[] bytes) throws Exception {
        if(bytes.length<34 || !MessageDigest.isEqual(digest(bytes,32), java.util.Arrays.copyOf(bytes,32)))
            throw new IOException("存档不完整");
        String json = UTF8.newDecoder().decode(ByteBuffer.wrap(bytes,32,bytes.length-32)).toString();
        validateShelf(json);
        return json;
    }
    private static void validateShelf(String json) throws IOException {
        boolean books = false;
        try(JsonReader reader=new JsonReader(new StringReader(json))){
            reader.beginObject();
            while(reader.hasNext()){
                if("books".equals(reader.nextName())){
                    if(books) throw new IOException();
                    books = true;
                    reader.beginArray();
                    while(reader.hasNext()){
                        if(reader.peek()!=JsonToken.BEGIN_OBJECT) throw new IOException();
                        reader.skipValue();
                    }
                    reader.endArray();
                } else reader.skipValue();
            }
            reader.endObject();
            if(!books || reader.peek()!=JsonToken.END_DOCUMENT)throw new IOException();
        }
    }

    private static void write(AtomicFile dest, byte[] checksum, byte[] data)throws IOException {
        FileOutputStream stream = dest.startWrite();
        try{
            if(checksum!=null)stream.write(checksum);
            stream.write(data);
            stream.getFD().sync();
            dest.finishWrite(stream);
        }catch(IOException|RuntimeException e){
            dest.failWrite(stream);
            throw e;
        }
        // Some AtomicFile implementations only log a failed rename. Check that
        // the committed file really has this generation's digest and length.
        byte[] expected=checksum==null?java.util.Arrays.copyOf(data,32):checksum;
        File target=dest.getBaseFile();
        if(target.length()!=data.length+(checksum==null?0:32))throw new IOException("存档写入校验失败。");
        try(DataInputStream in=new DataInputStream(new FileInputStream(target))){
            byte[] actual=new byte[32];
            in.readFully(actual);
            if(!MessageDigest.isEqual(expected,actual))throw new IOException("存档写入校验失败。");
        }
    }
    private static boolean exists(AtomicFile f) {
        File b=f.getBaseFile();
        return b.exists() || new File(b+".bak").exists();
    }

    synchronized String load(){
        if(!exists(main)&&!exists(prior)){
            writable=true;
            return "";
        }
        try{
            String result=checked(main.readFully());
            recovered=false; writable=true;
            return result;
        }catch(Exception invalid){
            try{
                String result=checked(prior.readFully());
                warning="最近存档不可用，已读取上一版。请核对后导出整书备份。";
                writable=true; recovered=true;
                return result;
            }catch(Exception noBackup){
                writable=false;
                return "{\"nativeError\":\"书架和上一版都无法读取，已停止写入。请保留应用数据，勿卸载或清除数据。\"}";
            }
        }
    }
    synchronized JSONObject previous()throws Exception{
        try{return new JSONObject(checked(prior.readFully()));}
        catch(Exception e){throw new IOException("暂无可读取的上一版。");}
    }
    synchronized String save(String json){
        if(!writable)return "存档读取失败，已禁止写入。";
        try{
            validateShelf(json);
            byte[] next=json.getBytes(UTF8);
            byte[] sha=digest(next,0);
            if(!recovered && exists(main)){
                byte[] old=main.readFully();
                if(old.length<34 || !MessageDigest.isEqual(digest(old,32), java.util.Arrays.copyOf(old,32)))return "原存档校验失败，已停止写入。请先导出备份。";
                if(MessageDigest.isEqual(sha, java.util.Arrays.copyOf(old,32)))return "";
                write(prior,null,old);
            }
            write(main,sha,next);
            recovered=false;
            return "";
        }catch(Exception e){return "本机书稿保存失败，请检查剩余空间并手动导出。";}
    }

    static byte[] read(InputStream in,int limit)throws IOException{
        if(in==null)throw new IOException("无法打开文件。");
        try(InputStream stream=in;ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] chunk=new byte[16384];
            int n;
            while((n=stream.read(chunk))!=-1){
                if(n>limit-out.size())throw new IOException("文件过大，请分卷后再试。");
                out.write(chunk,0,n);
            }
            return out.toByteArray();
        }
    }
    static String filename(JSONObject params){
        String name=Normalizer.normalize(params.optString("title","作品"),Normalizer.Form.NFC)
            .replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]","_").trim();
        if(name.isEmpty()||name.startsWith("."))name="作品";
        if(name.codePointCount(0,name.length())>48)name=name.substring(0,name.offsetByCodePoints(0,48));
        return name+("txt".equals(params.optString("format"))?".txt":".zheye");
    }
    static byte[] export(JSONObject params)throws Exception{
        if("txt".equals(params.optString("format")))return ("\uFEFF"+params.getString("text")).getBytes(UTF8);
        return wrap(params.getJSONObject("book"));
    }
    static byte[] wrap(JSONObject source)throws Exception{
        JSONObject book=new JSONObject();
        for(String k:FIELDS)if(source.has(k))book.put(k,source.get(k));
        validate(book);
        byte[] raw=book.toString().getBytes(UTF8);
        byte[] sha=hex(digest(raw,0)).getBytes(StandardCharsets.US_ASCII);
        int offset=HEADER.length+65;
        if(raw.length+offset>MAX)throw new IOException("整书不得超过 128 MB。");
        return ByteBuffer.allocate(offset+raw.length).put(HEADER).put(sha).put((byte)'\n').put(raw).array();
    }
    private static boolean header(byte[] raw,byte[] magic){
        if(raw.length<magic.length+66)return false;
        for(int i=0;i<magic.length;i++)if(raw[i]!=magic[i])return false;
        return true;
    }
    static JSONObject unwrap(byte[] raw)throws Exception{
        return unwrap(raw,HEADER);
    }
    private static JSONObject unwrap(byte[] raw,byte[] magic)throws Exception{
        int offset=magic.length+65;
        if(!header(raw,magic)||raw.length>MAX||raw[offset-1]!='\n'||!MessageDigest.isEqual(
            hex(digest(raw,offset)).getBytes(StandardCharsets.US_ASCII),
            java.util.Arrays.copyOfRange(raw,magic.length,offset-1)))throw new IOException("整书校验失败，文件可能不完整。");
        String json=UTF8.newDecoder().decode(ByteBuffer.wrap(raw,offset,raw.length-offset)).toString();
        // Refuse deeply nested or otherwise invalid documents before decoding into objects.
        try(JsonReader reader = new JsonReader(new StringReader(json))){
            walk(reader,0);
            if(reader.peek()!=JsonToken.END_DOCUMENT)throw new IOException();
        }catch(Exception bad){throw new IOException("整书结构异常。");}
        JSONObject book=new JSONObject(json);
        validate(book);
        return book;
    }

    private static void walk(JsonReader reader,int depth)throws IOException{
        if(depth>24)throw new IOException();
        if(reader.peek()==JsonToken.BEGIN_OBJECT){
            reader.beginObject();
            while(reader.hasNext()){
                String key=reader.nextName();
                if("__proto__".equals(key)||"prototype".equals(key)||"constructor".equals(key))throw new IOException();
                walk(reader,depth+1);
            }
            reader.endObject();
        }else if(reader.peek()==JsonToken.BEGIN_ARRAY){
            reader.beginArray();while(reader.hasNext())walk(reader,depth+1);reader.endArray();
        }else reader.skipValue();
    }
    static JSONObject importData(byte[] raw, String title)throws Exception{
        String suffix=title.toLowerCase(java.util.Locale.ROOT);
        if(header(raw,HEADER)||header(raw,PREVIOUS_FORMAT)||suffix.endsWith(".zheye")||suffix.endsWith(".mojian"))
            return new JSONObject().put("format","zheye").put("book",unwrap(raw,header(raw,PREVIOUS_FORMAT)?PREVIOUS_FORMAT:HEADER));
        if(raw.length==0)throw new IOException("文件是空的。");
        String text;
        try{
            Charset charset=raw.length>1&&((raw[0]==-1&&raw[1]==-2)||(raw[0]==-2&&raw[1]==-1))?StandardCharsets.UTF_16:UTF8;
            text=charset.newDecoder().decode(ByteBuffer.wrap(raw)).toString();
        }catch(Exception utf){text=Charset.forName("GB18030").newDecoder().decode(ByteBuffer.wrap(raw)).toString();}
        if(text.startsWith("\uFEFF"))text=text.substring(1);
        if(text.indexOf('\0')>=0)throw new IOException("请选择 TXT 或 .zheye 文件。");
        return new JSONObject().put("format","txt").put("title",title.replaceFirst("(?i)\\.[^.]+$",""))
            .put("text",text.replace("\r\n","\n").replace('\r','\n'));
    }
    private static void require(boolean ok)throws IOException{
        if(!ok)throw new IOException("整书数据格式不兼容，请检查章节和设定。");
    }
    private static void identify(JSONObject obj,Set<String> ids)throws Exception{
        String key=obj.getString("id");
        require(key.matches("[A-Za-z0-9][A-Za-z0-9_.-]{0,127}")&&ids.add(key));
        require(obj.get("title") instanceof String);
    }
    private static boolean includes(String[] values,String key){
        for(String s:values)if(key.equals(s))return true;
        return false;
    }
    private static void validate(JSONObject b)throws Exception{
        for(Iterator<String> i=b.keys();i.hasNext();)require(FIELDS.contains(i.next()));
        Set<String> ids=new HashSet<>();
        identify(b,ids);
        require(b.get("author") instanceof String&&b.get("outline") instanceof String&&b.get("daily") instanceof JSONObject);
        JSONArray volumes=b.getJSONArray("volumes");
        boolean active=false;
        for(int i=0;i<volumes.length();i++){
            JSONObject v=volumes.getJSONObject(i);
            identify(v,ids);
            JSONArray chapters=v.getJSONArray("chapters");
            for(int j=0;j<chapters.length();j++){
                JSONObject chapter=chapters.getJSONObject(j);
                identify(chapter,ids);
                require(chapter.get("text") instanceof String);
                if(chapter.getString("id").equals(b.getString("active")))active=true;
                if(chapter.has("summary"))require(chapter.get("summary") instanceof String);
                for(String k:new String[]{"history","variants"})if(chapter.has(k))require(chapter.optJSONArray(k)!=null);
                if(chapter.has("track"))require(chapter.optJSONObject("track")!=null);
            }
        }
        require(active);
        JSONArray notes=b.getJSONArray("notes");
        for(int i=0;i<notes.length();i++){
            JSONObject note=notes.getJSONObject(i);
            identify(note,ids);
            require(includes(NOTE_TYPES,note.getString("kind"))&&note.get("text") instanceof String);
            if(note.has("aliases"))require(note.optJSONArray("aliases")!=null);
        }
        for(String k:new String[]{"events","relations","marks","sessions","watchWords","proofIgnored","outlineHistory"})
            if(b.has(k))require(b.optJSONArray(k)!=null);
        JSONArray marks=b.optJSONArray("marks");
        if(marks!=null)for(int i=0;i<marks.length();i++){
            JSONObject m=marks.getJSONObject(i);
            require(includes(MARK_TYPES,m.getString("kind"))&&m.get("text") instanceof String&&m.get("chapterId") instanceof String);
        }
    }
}
