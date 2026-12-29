/* SPDX-License-Identifier: MIT OR Apache-2.0 */
package me.arnite.shopx.solo.preview;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ServiceWorkerWebSettings;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.View;
import android.view.WindowInsets;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/";
    private Set<String> bundled = Collections.emptySet();
    private WebView view;
    private WebMessagePort activePort;
    private static final String PROTOCOL = "shopx-solo-encrypted-file-v1";
    private static final int PICKER = 901;
    private static final int MAX_FILE = 2_000_000;
    private final ExecutorService fileIo = Executors.newSingleThreadExecutor();
    private FileRequest pending;

    private static final class FileRequest {
        final int id;
        final boolean save;
        final String payload;
        final WebMessagePort port;
        FileRequest(int id, boolean save, String payload, WebMessagePort port) {
            this.id=id; this.save=save; this.payload=payload; this.port=port;
        }
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        setContentView(initialize());
    }

    private View initialize() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setBackgroundColor(0xffeef6f2);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            layout.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, keyboard.bottom));
                return insets;
            });
        }
        TextView note = new TextView(this);
        note.setText("PRIVATE TEST  ·  Use sample data only");
        note.setTextColor(0xff173c33);
        note.setTextSize(12);
        int pad = Math.round(10 * getResources().getDisplayMetrics().density);
        note.setPadding(pad,pad,pad,pad);
        layout.addView(note);
        if (!getPackageName().endsWith(".preview")) note.setVisibility(View.GONE);
        try {
            String[] entries = getAssets().list("web");
            if(entries==null)throw new IOException("No local files");
            bundled = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(entries)));
            if(!bundled.contains("index.html"))throw new IOException("Missing app shell");
            view = new WebView(this);
            WebView.setWebContentsDebuggingEnabled(false);
            WebSettings ws = view.getSettings();
            // JS and DOM storage are solely for the trusted, packaged application.
            ws.setJavaScriptEnabled(true);
            ws.setDomStorageEnabled(true);
            ws.setUserAgentString(ws.getUserAgentString()+" ShopXSoloFilePreview/1");
            ws.setAllowFileAccess(false);
            ws.setAllowContentAccess(false);
            ws.setAllowFileAccessFromFileURLs(false);
            ws.setAllowUniversalAccessFromFileURLs(false);
            ws.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            ws.setSupportMultipleWindows(false);
            ws.setJavaScriptCanOpenWindowsAutomatically(false);
            ws.setBlockNetworkLoads(true);
            ws.setMediaPlaybackRequiresUserGesture(true);
            if (Build.VERSION.SDK_INT >= 26) ws.setSafeBrowsingEnabled(true);
            CookieManager.getInstance().setAcceptCookie(false);
            CookieManager.getInstance().setAcceptThirdPartyCookies(view,false);
            view.setWebChromeClient(new WebChromeClient());
            view.setWebViewClient(new WebViewClient() {
                @Override public void onPageStarted(WebView v,String url,android.graphics.Bitmap favicon) {
                    if(v==view){pending=null;closePort();}
                }

                @Override public void onPageFinished(WebView v,String url) {
                    if(!isShell(Uri.parse(url))||v!=view)return;
                    connectPicker(v);
                }
                @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r) {return load(r);}
                @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest r) {
                    return !("GET".equals(r.getMethod()) && isShell(r.getUrl()));
                }
                @Override public void onReceivedSslError(WebView v,android.webkit.SslErrorHandler h,android.net.http.SslError e) {h.cancel();}
                @Override public void onReceivedError(WebView v,WebResourceRequest r,android.webkit.WebResourceError e) {
                    if(r.isForMainFrame()){note.setVisibility(View.VISIBLE);note.setText("ShopX could not load. Check that Android System WebView is up to date.");}
                }
            });
            ServiceWorkerController workers = ServiceWorkerController.getInstance();
            ServiceWorkerWebSettings sw = workers.getServiceWorkerWebSettings();
            sw.setAllowContentAccess(false);
            sw.setAllowFileAccess(false);
            sw.setBlockNetworkLoads(true);
            workers.setServiceWorkerClient(new ServiceWorkerClient() {
                @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) {return load(r);}
            });
            layout.addView(view,new LinearLayout.LayoutParams(-1,0,1f));
            // Ignore all incoming Intent data. This Activity opens the local app only.
            view.loadUrl(START);
        } catch (RuntimeException | IOException badRuntime) {
            note.setVisibility(View.VISIBLE);
            note.setText("ShopX could not start. Android System WebView is required.");
        }
        return layout;
    }

    private static boolean local(Uri url) {
        return "https".equals(url.getScheme()) && HOST.equals(url.getEncodedAuthority());
    }

    private static boolean isShell(Uri url) {
        if(!local(url))return false;
        String p=url.getEncodedPath();
        return p==null || "/".equals(p) || "".equals(p) || "/index.html".equals(p);
    }

    private WebResourceResponse load(WebResourceRequest r) {
        Uri u=r.getUrl();
        if(!local(u))return deny(403,"Forbidden");
        if(!"GET".equals(r.getMethod()))return deny(405,"Method Not Allowed");
        String p=u.getEncodedPath();
        String name=isShell(u)?"index.html":p==null?"":p.substring(1);
        if(name.isEmpty()||!bundled.contains(name))return deny(404,"Not Found");
        try{
            InputStream bytes=getAssets().open("web/"+name);
            String mime=contentType(name);
            String encoding=(mime.startsWith("text/")||"application/manifest+json".equals(mime)||"image/svg+xml".equals(mime))?"UTF-8":null;
            return new WebResourceResponse(mime,encoding,200,"OK",
                       contentHeaders(),bytes);
        }catch(IOException missing){return deny(404,"Not Found");}
    }

    private static Map<String,String> contentHeaders() {
        Map<String,String> headers = new HashMap<>();
        headers.put("Cache-Control","no-cache");
        headers.put("X-Content-Type-Options","nosniff");
        return headers;
    }

    private static WebResourceResponse deny(int status,String message) {
        return new WebResourceResponse("text/plain","UTF-8",status,message,Collections.singletonMap("Cache-Control","no-store"),
             new ByteArrayInputStream(message.getBytes(StandardCharsets.UTF_8)));
    }

    private static String contentType(String name) {
        if(name.endsWith(".html"))return "text/html";
        if(name.endsWith(".mjs")||name.endsWith(".js"))return "text/javascript";
        if(name.endsWith(".css"))return "text/css";
        if(name.endsWith(".wasm"))return "application/wasm";
        if(name.endsWith(".png"))return "image/png";
        if(name.endsWith(".svg"))return "image/svg+xml";
        if(name.endsWith(".webmanifest"))return "application/manifest+json";
        return "text/plain";
    }

    private void connectPicker(WebView v) {
        if(activePort!=null)return;
        try {
            WebMessagePort[] channel=v.createWebMessageChannel();
            activePort=channel[0];
            activePort.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                @Override public void onMessage(WebMessagePort port,WebMessage msg) { onPickerMessage(port,msg); }
            });
            v.postWebMessage(new WebMessage(PROTOCOL,new WebMessagePort[]{channel[1]}),Uri.parse(START));
        } catch(RuntimeException unavailable) {
            closePort();
        }
    }

    private void onPickerMessage(WebMessagePort port,WebMessage message) {
        final String raw=message.getData();
        if(port!=activePort||view==null||!isShell(Uri.parse(view.getUrl()==null?"":view.getUrl()))||
            raw==null||raw.length()>MAX_FILE+200||message.getPorts()!=null&&message.getPorts().length!=0)return;
        int id;
        final FileRequest request;
        try {
            JSONObject body=new JSONObject(raw);
            id=body.getInt("id");
            if(id<=0)return;
            String kind=body.getString("kind");
            boolean save="save".equals(kind);
            if(!save&&!"open".equals(kind)){reply(port,id,"error","Unknown backup action.",null);return;}
            if(body.length()!=(save?3:2)){reply(port,id,"error","Invalid backup request.",null);return;}
            if(pending!=null){reply(port,id,"error","Finish the current file picker first.",null);return;}
            String payload=save?normalizeEnvelope(body.getString("payload")):null;
            if(save&&payload==null){reply(port,id,"error","Choose a ShopX encrypted backup up to 2 MB.",null);return;}
            request=new FileRequest(id,save,payload,port);
        } catch(JSONException failed) {return;}
        Intent pick=new Intent(request.save?Intent.ACTION_CREATE_DOCUMENT:Intent.ACTION_OPEN_DOCUMENT);
        pick.addCategory(Intent.CATEGORY_OPENABLE);
        if(request.save) {
            pick.setType("application/json");
            pick.putExtra(Intent.EXTRA_TITLE,"shopx-encrypted-backup.json");
        } else {
            // Document providers may label a valid ShopX JSON as plain text or binary.
            pick.setType("*/*");
            pick.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"application/json","text/plain","application/octet-stream"});
        }
        pending=request;
        try {startActivityForResult(pick,PICKER);}
        catch(RuntimeException unavailable) {
            pending=null;
            reply(port,request.id,"error","The Android document picker is unavailable.",null);
        }
    }

    @Override protected void onActivityResult(int code,int status,Intent result) {
        super.onActivityResult(code,status,result);
        if(code!=PICKER||pending==null)return;
        final FileRequest request=pending;
        if(status!=RESULT_OK||result==null||result.getData()==null){
            pending=null;
            reply(request.port,request.id,"cancelled",null,null);
            return;
        }
        final Uri uri=result.getData();
        final int permission=request.save?Intent.FLAG_GRANT_WRITE_URI_PERMISSION:Intent.FLAG_GRANT_READ_URI_PERMISSION;
        if(!"content".equals(uri.getScheme())||checkUriPermission(uri,android.os.Process.myPid(),android.os.Process.myUid(),permission)!=PackageManager.PERMISSION_GRANTED){
            pending=null;
            reply(request.port,request.id,"error","Android did not grant access to the selected document.",null);
            return;
        }
        fileIo.execute(()->{
            String payload=null,error=null;
            try {
                if(request.save)writeFile(uri,request.payload);
                else payload=readFile(uri);
            } catch(IOException|RuntimeException failed) {
                error=request.save?"Could not write the selected backup file. Discard any incomplete copy.":"Could not read a supported encrypted ShopX backup up to 2 MB.";
            }
            final String found=payload,failure=error;
            runOnUiThread(()->{
                if(pending!=request)return;
                pending=null;
                reply(request.port,request.id,failure==null?"ok":"error",failure,found);
            });
        });
    }

    private void writeFile(Uri uri,String payload) throws IOException {
        try(OutputStream output=getContentResolver().openOutputStream(uri,"w")){
            if(output==null)throw new IOException("Provider not available");
            output.write(payload.getBytes(StandardCharsets.UTF_8));
        }
    }

    private String readFile(Uri uri) throws IOException {
        try(InputStream input=getContentResolver().openInputStream(uri)) {
            if(input==null)throw new IOException("Provider not available");
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();
            byte[] buffer=new byte[8192];
            for(int n=input.read(buffer);n!=-1;n=input.read(buffer)) {
                if(n>MAX_FILE-bytes.size())throw new IOException("Document too large");
                bytes.write(buffer,0,n);
            }
            String payload=normalizeEnvelope(new String(bytes.toByteArray(),StandardCharsets.UTF_8));
            if(payload==null)throw new IOException("Unsupported envelope");
            return payload;
        }
    }

    // Normalize and accept only the ciphertext envelope. This checks its format,
    // not its authenticity: the Web app verifies the AES-GCM tag after unlock.
    private static String normalizeEnvelope(String payload) {
        if(payload==null||payload.length()==0||payload.length()>MAX_FILE||
           payload.getBytes(StandardCharsets.UTF_8).length>MAX_FILE)return null;
        try {
            org.json.JSONTokener tokenizer=new org.json.JSONTokener(payload);
            Object value=tokenizer.nextValue();
            if(!(value instanceof JSONObject)||tokenizer.nextClean()!=0)return null;
            JSONObject obj=(JSONObject)value;
            if(obj.length()!=4||!"shopx-drive-backup-v1".equals(obj.opt("format"))||
               !(obj.opt("salt") instanceof String)||!(obj.opt("iv") instanceof String)||
               !(obj.opt("data") instanceof String))return null;
            String salt=(String)obj.opt("salt"),iv=(String)obj.opt("iv"),cipher=(String)obj.opt("data");
            if(base64Bytes(salt)!=16||base64Bytes(iv)!=12||base64Bytes(cipher)<16)return null;
            String clean="{\"format\":\"shopx-drive-backup-v1\",\"salt\":\""+salt+
                "\",\"iv\":\""+iv+"\",\"data\":\""+cipher+"\"}";
            return clean.length()<=MAX_FILE?clean:null;
        } catch(JSONException|IllegalArgumentException bad){return null;}
    }

    private static int base64Bytes(String value) {
        if(value.length()==0||value.length()%4!=0)return -1;
        int last=value.length();
        if(value.charAt(last-1)=='=')last--;
        if(value.charAt(last-1)=='=')last--;
        for(int i=0;i<last;i++){
            char c=value.charAt(i);
            if(!(c>='A'&&c<='Z'||c>='a'&&c<='z'||c>='0'&&c<='9'||c=='+'||c=='/'))return -1;
        }
        return android.util.Base64.decode(value,android.util.Base64.NO_WRAP).length;
    }

    private void reply(WebMessagePort port,int id,String status,String error,String payload) {
        if(port!=activePort)return;
        try {
            JSONObject response=new JSONObject().put("id",id).put("status",status);
            if(error!=null)response.put("error",error);
            if(payload!=null)response.put("payload",payload);
            port.postMessage(new WebMessage(response.toString()));
        } catch(JSONException|IllegalStateException ignored) {}
    }

    private void closePort(){
        if(activePort==null)return;
        try {activePort.close();} catch(IllegalStateException ignored) {}
        activePort=null;
    }

    @Override protected void onDestroy() {
        pending=null;
        closePort();
        fileIo.shutdownNow();
        if(view!=null) {
            if(view.getParent() instanceof android.view.ViewGroup)(
                (android.view.ViewGroup)view.getParent()).removeView(view);
            view.destroy();
            view=null;
        }
        super.onDestroy();
    }
}
