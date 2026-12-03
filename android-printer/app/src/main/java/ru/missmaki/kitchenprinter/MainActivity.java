package ru.missmaki.kitchenprinter;

import android.app.Activity;
import android.os.Bundle;
import android.content.SharedPreferences;
import android.net.Uri;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.Button;
import java.nio.charset.StandardCharsets;
import android.webkit.*;
import android.util.Base64;
import org.json.JSONObject;
import java.net.Socket;
import java.net.InetSocketAddress;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;

/** Local outbound TCP only. No listener, cloud service key, or printer exposed online. */
public final class MainActivity extends Activity {
 private WebView web;
 private volatile boolean trusted=false;
 private SharedPreferences journal;
 private final ExecutorService serial=Executors.newSingleThreadExecutor();
 private final ScheduledExecutorService deadlines=Executors.newSingleThreadScheduledExecutor();
 private static final String HOME="https://missmaki.ru/kitchen/";
 private boolean allowed(String url){try{Uri u=Uri.parse(url);return "https".equals(u.getScheme())&&"missmaki.ru".equals(u.getHost())&&(u.getPort()==-1||u.getPort()==443)&&u.getPath()!=null&&u.getPath().startsWith("/kitchen/");}catch(Exception e){return false;}}
 @Override public void onCreate(Bundle state){
  super.onCreate(state);getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
  journal=getSharedPreferences("print-once",MODE_PRIVATE);
  if(!journal.contains("device"))journal.edit().putString("device",UUID.randomUUID().toString()).commit();
  web=new WebView(this);web.setWebContentsDebuggingEnabled(false);
  WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setJavaScriptCanOpenWindowsAutomatically(false);s.setSupportMultipleWindows(false);
  web.setWebChromeClient(new WebChromeClient());
  web.addJavascriptInterface(new Printer(),"MissMakiPrinter");
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){return !allowed(r.getUrl().toString());}
   @Override public void onPageStarted(WebView w,String url,android.graphics.Bitmap icon){trusted=false;}
   @Override public void onPageFinished(WebView w,String url){trusted=allowed(url);}
   @Override public void onReceivedSslError(WebView w,SslErrorHandler h,android.net.http.SslError e){trusted=false;h.cancel();}
  });
  LinearLayout layout=new LinearLayout(this);layout.setOrientation(LinearLayout.VERTICAL);
  LinearLayout bar=new LinearLayout(this);Button home=new Button(this);home.setText("Кухня");home.setOnClickListener(v->web.loadUrl(HOME));Button test=new Button(this);test.setText("Тест принтера");test.setOnClickListener(v->{try{java.io.ByteArrayOutputStream out=new java.io.ByteArrayOutputStream();try(java.io.InputStream in=getAssets().open("printer-test.html")){byte[] buf=new byte[8192];int n;while((n=in.read(buf))!=-1)out.write(buf,0,n);}String html=new String(out.toByteArray(),StandardCharsets.UTF_8);web.loadDataWithBaseURL(HOME+"printer-test-local/",html,"text/html","UTF-8",null);}catch(Exception e){android.widget.Toast.makeText(this,"Не удалось открыть тест",android.widget.Toast.LENGTH_LONG).show();}});bar.addView(home);bar.addView(test);layout.addView(bar);layout.addView(web,new LinearLayout.LayoutParams(-1,0,1));setContentView(layout);web.loadUrl(HOME);
 }
 private void result(String id,String claim,boolean ok){runOnUiThread(()->{if(trusted)web.evaluateJavascript("window.MMPrinting&&MMPrinting.nativeResult("+JSONObject.quote(id)+","+JSONObject.quote(claim)+","+ok+")",null);});}
 private final class Printer {
  @JavascriptInterface public String deviceId(){return trusted?journal.getString("device",""):"";}
  @JavascriptInterface public void send(String id,String claim,String encoded){
   if(!trusted)return;
   serial.execute(()->{
    boolean ok=false;
    try{
     UUID.fromString(id);UUID.fromString(claim);
     if(encoded==null||encoded.length()>1500000||journal.contains("job-"+id))throw new Exception("invalid/duplicate");
     byte[] data=Base64.decode(encoded,Base64.DEFAULT);
     if(data.length<8||data.length>1100000)throw new Exception("size");
     // Durable BEFORE touching the socket. Ambiguous sends are never automatically repeated.
     if(!journal.edit().putBoolean("job-"+id,true).commit())throw new Exception("journal");
     try(Socket socket=new Socket()){
      ScheduledFuture<?> deadline=deadlines.schedule(()->{try{socket.close();}catch(Exception ignored){}},15,TimeUnit.SECONDS);
      try{socket.connect(new InetSocketAddress("192.168.6.250",9100),5000);
      socket.setSoTimeout(5000);socket.getOutputStream().write(data);socket.getOutputStream().flush();ok=true;}finally{deadline.cancel(false);}
     }
    }catch(Exception e){/* Never log customer data, receipt bytes or credentials. */}
    result(id,claim,ok);
   });
  }
 }
 @Override protected void onDestroy(){trusted=false;serial.shutdown();deadlines.shutdown();if(web!=null){web.removeJavascriptInterface("MissMakiPrinter");web.destroy();}super.onDestroy();}
}
