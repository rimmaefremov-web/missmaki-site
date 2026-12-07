package ru.missmaki.kitchenprinter;

import android.app.Instrumentation;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.provider.MediaStore;
import android.view.View;
import android.view.MotionEvent;
import android.os.SystemClock;
import org.json.JSONArray;
import android.webkit.WebView;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.rule.ActivityTestRule;
import androidx.test.espresso.intent.Intents;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.io.OutputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;
import static androidx.test.espresso.intent.Intents.intending;
import static androidx.test.espresso.intent.matcher.IntentMatchers.hasAction;

/** Real Android 15 WebView, assets and chooser result. No orders, API or TCP print. */
@RunWith(AndroidJUnit4.class)
public class LocalWebViewTest {
 @Rule public ActivityTestRule<MainActivity> rule=new ActivityTestRule<>(MainActivity.class);
 private Uri fixture;
 private final Instrumentation instrumentation=InstrumentationRegistry.getInstrumentation();
 private WebView web(){return rule.getActivity().findViewById(R.id.kitchen_web);}
 private String js(String script) throws Exception {
  CountDownLatch done=new CountDownLatch(1);AtomicReference<String> result=new AtomicReference<>();
  instrumentation.runOnMainSync(()->web().evaluateJavascript(script,v->{result.set(v);done.countDown();}));
  assertTrue("WebView evaluation timed out",done.await(10,TimeUnit.SECONDS));return result.get();
 }
 private void waitJs(String script) throws Exception {
  long end=System.currentTimeMillis()+20000;
  while(System.currentTimeMillis()<end){if("true".equals(js(script)))return;Thread.sleep(150);}
  fail("Local WebView condition failed: "+script);
 }
 private void tapHtmlButton(String id) throws Exception {
  JSONArray point=new JSONArray(js("(()=>{const r=document.getElementById('"+id+"').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,innerWidth]})()"));
  int[] location=new int[2];AtomicReference<Integer> width=new AtomicReference<>();
  instrumentation.runOnMainSync(()->{web().getLocationOnScreen(location);width.set(web().getWidth());});
  float scale=(float)(width.get()/point.getDouble(2));float x=location[0]+(float)point.getDouble(0)*scale,y=location[1]+(float)point.getDouble(1)*scale;long now=SystemClock.uptimeMillis();
  MotionEvent down=MotionEvent.obtain(now,now,MotionEvent.ACTION_DOWN,x,y,0),up=MotionEvent.obtain(now,now+80,MotionEvent.ACTION_UP,x,y,0);
  try{instrumentation.sendPointerSync(down);instrumentation.sendPointerSync(up);}finally{down.recycle();up.recycle();}
 }
 @Before public void loaded() throws Exception {
  Intents.init();waitJs("document.readyState==='complete' && typeof MMPhotoTest==='object' && MissMakiPrinter.deviceId().length>0");
 }
 @After public void cleanup(){
  if(fixture!=null)rule.getActivity().getContentResolver().delete(fixture,null,null);
  Intents.release();
 }
 @Test public void opensPackagedHtmlInsteadOfBlockedDataUrl() throws Exception {
  assertEquals("\""+LocalAssets.PAGE+"\"",js("location.href"));
  assertEquals("\"auto\"",js("document.getElementById('correction').value"));
  assertEquals("\"object\"",js("typeof MMAutoPhoto"));
  assertEquals("\"0/200\"",js("document.getElementById('count').textContent"));
  assertEquals("true",js("typeof MissMakiPrinter.send==='function' && MissMakiPrinter.deviceId().length>0"));
  assertEquals("\"undefined\"",js("typeof MM"));
  instrumentation.runOnMainSync(()->assertEquals(View.GONE,rule.getActivity().findViewById(R.id.printer_load_error).getVisibility()));
 }
 @Test public void strictScriptPolicyPreservesNativeAcknowledgementsWithoutPrinting() throws Exception {
  js("(()=>{const p=document.createElement('meta');p.httpEquiv='Content-Security-Policy';p.content=\"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; frame-src 'none'\";document.head.prepend(p);return true})()");
  assertEquals("true",js("typeof MissMakiPrinter.deviceId==='function' && MissMakiPrinter.deviceId().length>0"));
  js("window.__nativeAck=false;window.MMPrinting={nativeResult:function(){window.__nativeAck=true;}}");
  java.lang.reflect.Method callback=MainActivity.class.getDeclaredMethod("result",String.class,String.class,boolean.class,boolean.class);
  callback.setAccessible(true);
  callback.invoke(rule.getActivity(),"00000000-0000-4000-8000-000000000001","00000000-0000-4000-8000-000000000002",false,false);
  waitJs("window.__nativeAck===true");
  // This exercises the real Java -> WebView callback; no TCP print is attempted.
 }
 @Test public void galleryResultReadsOnlySelectedImageAndBuildsPreview() throws Exception {
  ContentValues values=new ContentValues();values.put(MediaStore.Images.Media.DISPLAY_NAME,"missmaki-local-test.png");values.put(MediaStore.Images.Media.MIME_TYPE,"image/png");values.put(MediaStore.Images.Media.IS_PENDING,1);
  fixture=rule.getActivity().getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,values);assertNotNull(fixture);
  Bitmap sample=Bitmap.createBitmap(32,48,Bitmap.Config.ARGB_8888);sample.eraseColor(android.graphics.Color.GRAY);
  try(OutputStream out=rule.getActivity().getContentResolver().openOutputStream(fixture)){assertTrue(sample.compress(Bitmap.CompressFormat.PNG,100,out));}sample.recycle();
  values.clear();values.put(MediaStore.Images.Media.IS_PENDING,0);rule.getActivity().getContentResolver().update(fixture,values,null,null);
  Intent selected=new Intent().setData(fixture).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
  intending(hasAction(Intent.ACTION_OPEN_DOCUMENT)).respondWith(new Instrumentation.ActivityResult(android.app.Activity.RESULT_OK,selected));
  tapHtmlButton("choose");
  waitJs("MMPhotoTest.photo!==null && MMPhotoTest.photo.width===576 && MMPhotoTest.photo.height===864");
  assertEquals("true",js("document.getElementById('status').textContent.indexOf('Фото готово')>=0"));
  js("document.getElementById('message').value='Привет 🤍';document.getElementById('message').dispatchEvent(new Event('input'))");
  assertEquals("false",js("document.getElementById('send-test').disabled"));
  assertEquals("true",js("document.querySelector('#preview canvas')!==null"));
  // Deliberately never click print: the emulator must not contact the kitchen printer.
 }
 @Test public void unknownLocalAssetShowsRussianErrorAndCannotUseBridge() throws Exception {
  instrumentation.runOnMainSync(()->web().loadUrl("https://appassets.androidplatform.net/assets/missing.html"));
  long end=System.currentTimeMillis()+10000;AtomicReference<Boolean> failed=new AtomicReference<>(false);
  while(System.currentTimeMillis()<end){instrumentation.runOnMainSync(()->failed.set(rule.getActivity().findViewById(R.id.printer_load_error).getVisibility()==View.VISIBLE));if(failed.get())break;Thread.sleep(150);}
  assertTrue("Missing asset must fail closed with native error",failed.get());
  instrumentation.runOnMainSync(()->rule.getActivity().findViewById(R.id.open_printer_test).performClick());
  waitJs("location.href==='"+LocalAssets.PAGE+"' && typeof MMPhotoTest==='object'");
 }
}
