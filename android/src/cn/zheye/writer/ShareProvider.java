package cn.zheye.writer;

import android.content.ClipData;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.UUID;

/** Only share a short-lived, read-only copy. Never expose the live library. */
public final class ShareProvider extends ContentProvider {
    private static final String AUTHORITY="cn.zheye.writer.share";
    private static final long EXPIRES=24L*60L*60L*1000L;
    private static File folder(Context c){return new File(c.getCacheDir(),"share");}

    static void clean(Context ctx){
        File[] files=folder(ctx).listFiles();
        if(files==null)return;
        for(File f:files)if(f.isFile()&&System.currentTimeMillis()-f.lastModified()>EXPIRES)f.delete();
    }

    static Intent publish(Context ctx,String title,byte[] bytes)throws IOException{
        clean(ctx);
        File dir=folder(ctx);
        if(!dir.isDirectory()&&!dir.mkdir())throw new IOException("无法创建分享文件夹。");
        File f=new File(dir,UUID.randomUUID().toString());
        try(FileOutputStream out=new FileOutputStream(f)){out.write(bytes);out.getFD().sync();}
        Uri uri=new Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(f.getName()).appendPath(title).build();
        Intent send=new Intent(Intent.ACTION_SEND).setType(mime(uri))
            .putExtra(Intent.EXTRA_STREAM,uri).putExtra(Intent.EXTRA_TITLE,title);
        send.setClipData(ClipData.newRawUri(title,uri));
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        return Intent.createChooser(send,"分享文件");
    }
    private File resolve(Uri uri){
        if(!AUTHORITY.equals(uri.getAuthority())||uri.getPathSegments().size()!=2)return null;
        String id=uri.getPathSegments().get(0);
        if(!id.matches("[a-f0-9-]{36}"))return null;
        File f=new File(folder(getContext()),id);
        return f.isFile()&&System.currentTimeMillis()-f.lastModified()<EXPIRES?f:null;
    }
    private static String mime(Uri uri){
        String name=uri.getLastPathSegment();
        return name!=null&&name.endsWith(".txt")?"text/plain":"application/octet-stream";
    }
    @Override public String getType(Uri uri){return mime(uri);}
    @Override public boolean onCreate(){return true;}
    @Override public Cursor query(Uri uri,String[] columns,String where,String[] args,String order){
        File f=resolve(uri);
        if(columns==null)columns=new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE};
        MatrixCursor cursor=new MatrixCursor(columns,1);
        if(f!=null){
            Object[] values=new Object[columns.length];
            for(int i=0;i<columns.length;i++){
                if(OpenableColumns.DISPLAY_NAME.equals(columns[i]))values[i]=uri.getLastPathSegment();
                if(OpenableColumns.SIZE.equals(columns[i]))values[i]=f.length();
            }
            cursor.addRow(values);
        }
        return cursor;
    }
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode)throws FileNotFoundException{
        File f=resolve(uri);
        if(f==null||!"r".equals(mode))throw new FileNotFoundException();
        return ParcelFileDescriptor.open(f,ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public int delete(Uri u,String s,String[] args){throw new UnsupportedOperationException();}
    @Override public int update(Uri u,ContentValues v,String s,String[] args){throw new UnsupportedOperationException();}
    @Override public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
}
