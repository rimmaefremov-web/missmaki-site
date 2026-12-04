package ru.missmaki.kitchenprinter;

import android.app.Activity;
import android.os.Bundle;
import android.content.SharedPreferences;
import android.content.Intent;
import java.io.ByteArrayInputStream;
import android.net.Uri;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.Button;
import android.widget.TextView;
import android.view.View;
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
 private TextView loadError;
 private boolean pageFailed=false;
 private volatile boolean trusted=false;
 private volatile boolean offlineTest=false;
 private ValueCallback<Uri[]> photoCallback;
 private static final int PICK_PHOTO=41;
 private SharedPreferences journal;
 private final ExecutorService serial=Executors.newSingleThreadExecutor();
 private final ScheduledExecutorService deadlines=Executors.newSingleThreadScheduledExecutor();
 private static final String HOME="https://missmaki.ru/kitchen/";

 @Override public void onCreate(Bundle state){
  super.onCreate(state);getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
  journal=getSharedPreferences("print-once",MODE_PRIVATE);
  if(!journal.contains("device"))journal.edit().putString("device",UUID.randomUUID().toString()).commit();
  web=new WebView(this);web.setId(R.id.kitchen_web);web.setWebContentsDebuggingEnabled(false);
  loadError=new TextView(this);loadError.setId(R.id.printer_load_error);loadError.setPadding(24,24,24,24);loadError.setTextSize(18);loadError.setVisibility(View.GONE);
  WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);s.setJavaScriptCanOpenWindowsAutomatically(false);s.setSupportMultipleWindows(false);
  web.setWebChromeClient(new WebChromeClient(){
   @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> callback,FileChooserParams params){
    if(!trusted||!offlineTest)return false;
    if(photoCallback!=null)photoCallback.onReceiveValue(null);
    photoCallback=callback;
    Intent picker=new Intent(Intent.ACTION_OPEN_DOCUMENT);picker.addCategory(Intent.CATEGORY_OPENABLE);picker.setType("image/*");picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,false);picker.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    try{startActivityForResult(picker,PICK_PHOTO);}catch(Exception e){photoCallback.onReceiveValue(null);photoCallback=null;}
    return true;
   }
  });
  web.addJavascriptInterface(new Printer(),"MissMakiPrinter");
  web.setWebViewClient(new WebViewClient(){
   @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){if(LocalAssets.navigationAllowed(r.getUrl().toString(),offlineTest,BuildConfig.PHOTO_TEST))return false;if(r.isForMainFrame())failedPage();return true;}
   @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){
    String url=r.getUrl().toString(),asset=LocalAssets.path(url);
    if(offlineTest&&asset!=null){
     try{
      WebResourceResponse response=new WebResourceResponse(asset.endsWith(".html")?"text/html":"application/javascript","UTF-8",getAssets().open(asset));
      response.setResponseHeaders(java.util.Collections.singletonMap("Cache-Control","no-store"));return response;
     }catch(Exception e){return denied();}
    }
    if(offlineTest||BuildConfig.PHOTO_TEST)return denied();
    return super.shouldInterceptRequest(w,r);
   }
   @Override public void onPageStarted(WebView w,String url,android.graphics.Bitmap icon){trusted=false;if(!LocalAssets.navigationAllowed(url,offlineTest,BuildConfig.PHOTO_TEST)){failedPage();return;}pageFailed=false;loadError.setVisibility(View.GONE);web.setVisibility(View.VISIBLE);}
   @Override public void onPageFinished(WebView w,String url){trusted=!pageFailed&&LocalAssets.navigationAllowed(url,offlineTest,BuildConfig.PHOTO_TEST);}
   @Override public void onReceivedError(WebView w,WebResourceRequest r,WebResourceError e){if(r.isForMainFrame())failedPage();}
   @Override public void onReceivedHttpError(WebView w,WebResourceRequest r,WebResourceResponse e){if(r.isForMainFrame())failedPage();}
   @Override public void onReceivedSslError(WebView w,SslErrorHandler h,android.net.http.SslError e){failedPage();h.cancel();}
  });
  LinearLayout layout=new LinearLayout(this);layout.setOrientation(LinearLayout.VERTICAL);
  LinearLayout bar=new LinearLayout(this);Button home=new Button(this);home.setText("Кухня");home.setOnClickListener(v->{offlineTest=false;web.getSettings().setAllowContentAccess(false);web.loadUrl(HOME);});Button test=new Button(this);test.setId(R.id.open_printer_test);test.setText("Тест принтера");test.setOnClickListener(v->openPrinterTest());if(!BuildConfig.PHOTO_TEST)bar.addView(home);bar.addView(test);layout.addView(bar);layout.addView(loadError);layout.addView(web,new LinearLayout.LayoutParams(-1,0,1));setContentView(layout);if(BuildConfig.PHOTO_TEST)openPrinterTest();else web.loadUrl(HOME);
 }
 private WebResourceResponse denied(){return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",java.util.Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));}
 private void failedPage(){
  trusted=false;pageFailed=true;
  loadError.setText(offlineTest?"Не удалось открыть встроенный фото-тест. Нажмите «Тест принтера», чтобы повторить.":"Не удалось открыть кухню. Проверьте соединение и повторите вход.");
  loadError.setVisibility(View.VISIBLE);web.setVisibility(View.GONE);
 }
 private void openPrinterTest(){
  offlineTest=true;trusted=false;web.getSettings().setAllowContentAccess(true);
  web.loadUrl(LocalAssets.PAGE);
 }

 @Override protected void onActivityResult(int requestCode,int resultCode,Intent data){
  super.onActivityResult(requestCode,resultCode,data);
  if(requestCode!=PICK_PHOTO||photoCallback==null)return;
  ValueCallback<Uri[]> callback=photoCallback;photoCallback=null;
  Uri uri=resultCode==RESULT_OK&&data!=null?data.getData():null;
  if(uri==null&&resultCode==RESULT_OK&&data!=null&&data.getClipData()!=null&&data.getClipData().getItemCount()==1)uri=data.getClipData().getItemAt(0).getUri();
  if(!trusted||!offlineTest||uri==null||!"content".equals(uri.getScheme()))callback.onReceiveValue(null);else callback.onReceiveValue(new Uri[]{uri});
 }
 private void result(String id,String claim,boolean ok,boolean retryable){runOnUiThread(()->{if(trusted)web.evaluateJavascript("window.MMPrinting&&MMPrinting.nativeResult("+JSONObject.quote(id)+","+JSONObject.quote(claim)+","+ok+","+retryable+")",null);});}
 private final class Printer {
  @JavascriptInterface public String deviceId(){return trusted?journal.getString("device",""):"";}
  @JavascriptInterface public boolean hasAttempt(String id){try{UUID.fromString(id);return !trusted||journal.contains("job-"+id);}catch(Exception e){return true;}}
  @JavascriptInterface public void send(String id,String claim,String encoded){
   if(!trusted)return;
   serial.execute(()->{
    boolean ok=false,retryable=false;
    try{
     UUID.fromString(id);UUID.fromString(claim);
     if(encoded==null||encoded.length()>1500000||journal.contains("job-"+id))throw new Exception("invalid/duplicate");
     byte[] data=Base64.decode(encoded,Base64.DEFAULT);
     if(data.length<8||data.length>1100000)throw new Exception("size");
     // Connection failures before journalling/writing are safe to retry.
     retryable=true;
     try(Socket socket=new Socket()){
      ScheduledFuture<?> deadline=deadlines.schedule(()->{try{socket.close();}catch(Exception ignored){}},15,TimeUnit.SECONDS);
      try{socket.connect(new InetSocketAddress("192.168.6.250",9100),5000);
      retryable=false;
      if(!journal.edit().putBoolean("job-"+id,true).commit())throw new Exception("journal");
      socket.setSoTimeout(5000);socket.getOutputStream().write(data);socket.getOutputStream().flush();ok=true;}finally{deadline.cancel(false);}
     }
    }catch(Exception e){/* Never log customer data, receipt bytes or credentials. */}
    result(id,claim,ok,retryable);
   });
  }
 }
 @Override protected void onDestroy(){trusted=false;if(photoCallback!=null){photoCallback.onReceiveValue(null);photoCallback=null;}serial.shutdown();deadlines.shutdown();if(web!=null){web.removeJavascriptInterface("MissMakiPrinter");web.destroy();}super.onDestroy();}
}
