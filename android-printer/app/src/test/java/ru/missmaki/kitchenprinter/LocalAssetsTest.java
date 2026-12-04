package ru.missmaki.kitchenprinter;

import org.junit.Test;
import static org.junit.Assert.*;

public class LocalAssetsTest {
 @Test public void packagedPageAndWorkerUseSameLocalOrigin(){
  assertEquals("printer-test.html",LocalAssets.path(LocalAssets.PAGE));
  assertEquals("gift-codecs/tiff-worker.js",LocalAssets.path("https://appassets.androidplatform.net/assets/gift-codecs/tiff-worker.js"));
  assertEquals("gift-codecs/vendor/heic2any.js",LocalAssets.path("https://appassets.androidplatform.net/assets/gift-codecs/vendor/heic2any.js"));
  assertTrue(LocalAssets.navigationAllowed(LocalAssets.PAGE,true,true));
 }
 @Test public void noDataUrlsTraversalArbitraryAssetsOrNetworkFallback(){
  for(String url:new String[]{"data:text/html;charset=utf-8;base64,PGgxPkV4YW1wbGU8L2gxPg==","file:///android_asset/printer-test.html","content://photos/1","http://appassets.androidplatform.net/assets/printer-test.html","https://appassets.androidplatform.net.evil.example/assets/printer-test.html","https://evil.example/assets/printer-test.html","https://appassets.androidplatform.net/assets/../printer-test.html","https://appassets.androidplatform.net/assets/%2e%2e/printer-test.html","https://appassets.androidplatform.net/assets/config.js","https://appassets.androidplatform.net/assets/printer-test.html?url=https://evil.example","https://appassets.androidplatform.net/assets/printer-test.html#other","https://user@appassets.androidplatform.net/assets/printer-test.html"}){
   assertNull(url,LocalAssets.path(url));assertFalse(url,LocalAssets.navigationAllowed(url,true,true));
  }
 }
 @Test public void workingKitchenStaysSeparateFromPhotoOnlyApp(){
  assertTrue(LocalAssets.navigationAllowed("https://missmaki.ru/kitchen/",false,false));
  assertFalse(LocalAssets.navigationAllowed("https://missmaki.ru/kitchen/",true,true));
  assertFalse(LocalAssets.navigationAllowed("https://missmaki.ru.evil.example/kitchen/",false,false));
  assertFalse(LocalAssets.navigationAllowed("https://missmaki.ru/",false,false));
 }
}
