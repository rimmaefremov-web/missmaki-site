package ru.missmaki.kitchenprinter;

import java.net.URI;

/** Fixed HTTPS namespace backed ONLY by packaged assets; never a network fallback. */
public final class LocalAssets {
 public static final String HOST="appassets.androidplatform.net";
 public static final String PAGE="https://"+HOST+"/assets/printer-test.html";
 private LocalAssets(){}
 public static String path(String url){
  try{
   URI u=new URI(url);
   if(!"https".equals(u.getScheme())||!HOST.equals(u.getHost())||u.getUserInfo()!=null||(u.getPort()!=-1&&u.getPort()!=443)||u.getRawQuery()!=null||u.getRawFragment()!=null)return null;
   switch(u.getRawPath()){
    case "/assets/printer-test.html": return "printer-test.html";
    case "/assets/gift-codecs/tiff-worker.js": return "gift-codecs/tiff-worker.js";
    case "/assets/gift-codecs/vendor/heic2any.js": return "gift-codecs/vendor/heic2any.js";
    case "/assets/gift-codecs/vendor/UTIF.js": return "gift-codecs/vendor/UTIF.js";
    case "/assets/gift-codecs/vendor/pako.js": return "gift-codecs/vendor/pako.js";
    default: return null;
   }
  }catch(Exception e){return null;}
 }
 public static boolean isPage(String url){return "printer-test.html".equals(path(url));}
 public static boolean navigationAllowed(String url,boolean offline,boolean photoOnly){
  if(offline||photoOnly)return isPage(url);
  try{URI u=new URI(url);return "https".equals(u.getScheme())&&"missmaki.ru".equals(u.getHost())&&u.getUserInfo()==null&&(u.getPort()==-1||u.getPort()==443)&&u.getPath()!=null&&u.getPath().startsWith("/kitchen/");}catch(Exception e){return false;}
 }
}
