/*
Copyright (c) 2017-2019 Divested Computing Group
This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.
This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.
You should have received a copy of the GNU General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/
package app.ftl.claudelite;

import static android.webkit.WebView.HitTestResult.IMAGE_TYPE;
import android.Manifest;
import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ContentResolver;
import android.content.ClipData;
import android.content.ContentValues;
import android.database.Cursor;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;

import android.media.MediaScannerConnection;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.view.ContextMenu;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.MimeTypeMap;
import android.webkit.URLUtil;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import android.webkit.ValueCallback;
import android.net.Uri;

import androidx.core.content.FileProvider;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.Profile;
import androidx.webkit.ProfileStore;
import androidx.webkit.URLUtilCompat;
import androidx.webkit.UserAgentMetadata;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;


import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.Date;
import java.util.Locale;

public class MainActivity extends Activity {

    private WebView chatWebView = null;
    private WebSettings chatWebSettings = null;
    private CookieManager chatCookieManager = null;
    private final Context context = this;
    private static final String TAG = "ClaudeLite";
    private String urlToLoad = "https://claude.ai/new";
    private static final String HOME_URL = "https://claude.ai/new";
    private static final String LAST_CHAT = "last_chat_";  //per account: the chat that was open when the app left the screen
    private static boolean forceHome = false;  //an account switch starts on the home page, a crash or kill restore returns to the chat
    private static final long AWAY_SIDEBAR_MS = 1500;  //away at all: an open sidebar is closed again
    private static final long STALE_MS = 10L * 60 * 1000;  //away this long: the kept page can show old state (usage limit notice, reset time), so it loads again
    private long leftAt = 0;  //when the app left the screen, 0 when it came back from a file picker or a link and keeps its page
    private boolean exitedByBack = false;  //left with the back button: the next open always starts on the home page
    private boolean coverable = false;
    private boolean clearHistoryPending = false;
    private static final String THEME_JS_OBJECT = "claudeLiteTheme";
    private static final String PREFS = "claude_lite";
    private AssetCache assetCache;
    private boolean focusPromptPending = false;  //opened as the digital assistant, focus the prompt once the page is ready
    private final android.os.Handler barHandler = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable barSampler = this::sampleBars;
    private android.graphics.Bitmap barPixel;
    private boolean barSampling = false;
    private int pageColor = 0xFFFFFFFF;
    private int lastStatusColor = 0;
    private int lastNavColor = 0;
    private int lastLight = -1;
    private int barTargetStatus = 0;
    private int barTargetNav = 0;
    private long barDeadline = 0;
    private boolean barLoop = false;

    private ValueCallback<Uri[]> mUploadMessage;
    private final static int FILE_CHOOSER_REQUEST_CODE = 1;
    private final static int CAMERA_REQUEST_CODE = 2;
    private static final String CHOOSER_JS_OBJECT = "claudeLiteChooser";
    private static final String ACCOUNT_JS_OBJECT = "claudeLiteAccounts";
    private static final String READY_JS_OBJECT = "claudeLiteReady";
    private static final String AWAKE_JS_OBJECT = "claudeLiteAwake";
    private static final String HAPTIC_JS_OBJECT = "claudeLiteHaptic";
    private static final String COUNTER_JS_OBJECT = "claudeLiteCounter";
    private final java.util.concurrent.atomic.AtomicBoolean tokenizerLoading = new java.util.concurrent.atomic.AtomicBoolean();
    private static final long AWAKE_MAX_MS = 150000;  //the page refreshes this while a reply streams, so a lost page cannot hold the screen on
    private final Runnable awakeExpire = () -> setKeepAwake(false);
    private static final long COVER_MAX_MS = 3500;  //never keep the page hidden longer than this
    private static final long SHELL_HOLD_MS = 600;  //logo cover only: how long to wait for the header once the prompt box is drawn
    private View bootCover = null;
    private boolean coverSnapshot = false;  //the cover shows the last home screen, not the logo
    private boolean snapTaken = false;
    private int captureTries = 0;
    private final Runnable coverTimeout = this::hideCover;
    private final Runnable shellReveal = this::hideCover;
    private static final String DEFAULT_PROFILE = "Default";
    private String chooserHint = null;  //camera, photos or files, set by the Add sheet tiles for the next file chooser
    private long chooserHintAt = 0;
    private File cameraFile = null;
    private Uri cameraUri = null;

    //Accounts: each one has its own WebView profile, so cookies, storage and cache stay separate
    private JSONArray accounts = new JSONArray();
    private String activeId = "a0";
    private String activeProfile = DEFAULT_PROFILE;
    private final static int STORAGE_PERMISSION_REQUEST_CODE = 101;

    private static final String ORIGIN = "https://claude.ai";
    private static final String DOWNLOAD_JS_OBJECT = "claudeLiteDownload";
    //Hosts that stay inside the app. Links to anything else open in the default browser.
    private static final String[] IN_APP_HOSTS = {"claude.ai", "claude.com", "anthropic.com", "accounts.google.com",
            "appleid.apple.com", "stripe.com", "hcaptcha.com", "cloudflare.com"};

    private android.webkit.PermissionRequest pendingPermissionRequest;  //waits for the RECORD_AUDIO runtime permission
    private String[] pendingBlobDownload;  //url, filename, mimetype waiting for the storage permission

    @Override
    protected void onPause() {
        if (chatCookieManager!=null) chatCookieManager.flush();
        super.onPause();
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            setTheme(android.R.style.Theme_DeviceDefault_DayNight);
        }
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        //Create the WebView. The account's profile has to be set before the WebView is used.
        loadAccounts();
        android.view.ViewGroup rootView = findViewById(R.id.root);
        chatWebView = new WebView(this);
        rootView.addView(chatWebView, 0, new android.widget.FrameLayout.LayoutParams(
                android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT));
        applyProfile(chatWebView);
        assetCache = new AssetCache(getApplicationContext());
        File[] legacy = getCacheDir().listFiles((dir, name) -> name.startsWith("home") && !name.startsWith("home3_"));  //older pictures may show a usage limit notice
        if (legacy != null) {
            for (File f : legacy) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
        pageColor = savedBarColor();
        chatWebView.setBackgroundColor(pageColor);
        applySystemBars(pageColor, navFor(pageColor));
        registerForContextMenu(chatWebView);

        //Set cookie options
        chatCookieManager = cookieManager();
        chatCookieManager.setAcceptCookie(true);
        chatCookieManager.setAcceptThirdPartyCookies(chatWebView, true);  //the login captcha runs in a third-party frame

        registerForContextMenu(chatWebView);

        chatWebView.setWebChromeClient(new WebChromeClient(){
            @Override
            public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
                if (consoleMessage.message().contains("NotAllowedError: Write permission denied.")) {  //this error occurs when user copies to clipboard
                    Toast.makeText(context, R.string.error_copy,Toast.LENGTH_LONG).show();
                    return true;
                }
                return false;
            }

            @Override
            public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
                //ACTION_GET_CONTENT grants access to the picked file, no storage permission needed
                if (mUploadMessage != null) {
                    mUploadMessage.onReceiveValue(null);
                    mUploadMessage = null;
                }

                mUploadMessage = filePathCallback;

                //The Add sheet tiles say which picker the user wants
                String hint = takeChooserHint();
                boolean multiple = fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                chatWebView.evaluateJavascript("window.__clChooserAt=Date.now()", null);
                //A tile, or a page input with the capture attribute, asks for the camera
                boolean camera = "camera".equals(hint)
                        || (fileChooserParams.isCaptureEnabled() && acceptsImages(fileChooserParams.getAcceptTypes()));
                if (camera && launchCamera()) return true;
                if ("photos".equals(hint) && launchChooser(photoIntent(multiple))) return true;

                //createIntent() carries the accept types the page asked for
                Intent intent = null;
                try {
                    intent = fileChooserParams.createIntent();
                } catch (RuntimeException e) {
                    Log.w(TAG, "[onShowFileChooser] createIntent failed", e);
                }
                if (intent == null) {
                    intent = new Intent(Intent.ACTION_GET_CONTENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                }
                if (fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                try {
                    startActivityForResult(intent, FILE_CHOOSER_REQUEST_CODE);
                } catch (android.content.ActivityNotFoundException e) {
                    mUploadMessage.onReceiveValue(null);
                    mUploadMessage = null;
                }
                return true;
            }

            //Sign-in with Google opens a popup that talks back to the page, so it needs a real child window
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, android.os.Message resultMsg) {
                return openPopup(resultMsg);
            }

            @Override
            public void onCloseWindow(WebView window) {
                if (window == popupView) barHandler.post(() -> closePopup());  //never destroy a WebView inside its own callback
            }

            @Override
            public void onPermissionRequest(final android.webkit.PermissionRequest request) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    if (request.getResources().length > 0 && request.getResources()[0].equals(android.webkit.PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                            request.grant(request.getResources());
                        } else {
                            // Keep the request and answer it in onRequestPermissionsResult, otherwise the first recording never starts
                            if (pendingPermissionRequest != null) pendingPermissionRequest.deny();
                            pendingPermissionRequest = request;
                            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 123);
                        }
                    } else {
                        request.deny();
                    }
                } else {
                    request.grant(request.getResources()); // For older Android versions, permissions are granted at install time
                }
            }

        });  //needed to share link

        chatWebView.setWebViewClient(new WebViewClient() {
            //Static Claude files come from the disk cache, analytics requests are dropped
            @Override
            public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return assetCache.intercept(request);
            }

            //Links to other sites open in the browser. Redirects stay, so sign-in and SSO keep working.
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return routeExternal(request, false);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (clearHistoryPending && url != null && isHome(Uri.parse(url))) {
                    clearHistoryPending = false;
                    view.clearHistory();  //back from the home page leaves the app, it does not return to the old chat
                }
                scheduleBarSample();
                if (focusPromptPending) {
                    focusPromptPending = false;
                    focusPrompt();
                }
            }

            //WebResourceError is API 23+, and the framework only calls this overload on API 23+
            @TargetApi(Build.VERSION_CODES.M)
            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    hideCover();
                    Log.w(TAG, "[onReceivedError] " + error.getErrorCode() + ": " + error.getDescription() + " @ " + request.getUrl());
                }
            }

            //The renderer was killed or crashed. Returning false would take the whole app down, so start a fresh WebView instead.
            @TargetApi(Build.VERSION_CODES.O)
            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                Log.w(TAG, "[onRenderProcessGone] crashed=" + detail.didCrash());
                if (view == chatWebView) barHandler.post(() -> { if (!isFinishing()) restartKeepingPage(); });
                return true;
            }
        });

        chatWebView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
            if (url.startsWith("blob:")) {  //DownloadManager only handles http(s), e.g. generated images are blobs
                downloadBlob(url, URLUtilCompat.getFilenameFromContentDisposition(contentDisposition), mimetype);
                return;
            }
            Uri source = Uri.parse(url);
            Log.d(TAG,"DownloadManager: " + url);
            DownloadManager.Request request = new DownloadManager.Request(source);
            request.addRequestHeader("Cookie", chatCookieManager.getCookie(url));
            request.addRequestHeader("Accept", "text/html, application/xhtml+xml, *" + "/" + "*");
            request.addRequestHeader("Accept-Language", "en-US,en;q=0.9");
            request.addRequestHeader("Referer", url);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED); //Notify client once download is completed!
            String filename = URLUtilCompat.getFilenameFromContentDisposition(contentDisposition);
            if (filename == null) filename = URLUtilCompat.guessFileName(url, contentDisposition, mimetype);  // only if getFilenameFromContentDisposition does not work and returns null
            filename = freeDownloadName(filename);  //patch2.py taken: patch2(1).py
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);
            Toast.makeText(this, getString(R.string.download) + "\n" + filename, Toast.LENGTH_SHORT).show();
            DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
            assert dm != null;
            dm.enqueue(request);
        });

        //Bridge used by downloadBlob(). Only the Claude origin can post to it.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(chatWebView, DOWNLOAD_JS_OBJECT, Collections.singleton(ORIGIN),
                    (view, message, sourceOrigin, isMainFrame, replyProxy) -> onBlobReceived(message.getData()));
        }
        //Pages often revoke a blob URL right after starting the download, before downloadBlob() can read it
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(chatWebView,
                    "(function(){var revoke=URL.revokeObjectURL;" +
                    "URL.revokeObjectURL=function(u){setTimeout(function(){revoke.call(URL,u);},60000);};})();",
                    Collections.singleton(ORIGIN));
        }
        //The page names a download only through the anchor's download attribute, which the WebView does not pass on for blob URLs
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(chatWebView, readAsset("download_names.js"),
                    Collections.singleton(ORIGIN));
        }

        //Camera, Photos and Files tiles tell which picker the next file chooser should open
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(chatWebView, CHOOSER_JS_OBJECT, Collections.singleton(ORIGIN),
                    (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                        String kind = message.getData();
                        if ("camera".equals(kind) || "photos".equals(kind) || "files".equals(kind)) {
                            chooserHint = kind;
                            chooserHintAt = android.os.SystemClock.uptimeMillis();
                        }
                    });
        }
        //Add sheet tweaks: bigger rows, picker tiles, direct file picker
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(chatWebView, readAsset("add_sheet.js"),
                    Collections.singleton(ORIGIN));
        }
        //Account button in the page header
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addWebMessageListener(chatWebView, ACCOUNT_JS_OBJECT, Collections.singleton(ORIGIN),
                    (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                        if (isMainFrame) onAccountMessage(message.getData(), replyProxy);
                    });
            WebViewCompat.addDocumentStartJavaScript(chatWebView, readAsset("account_switcher.js"),
                    Collections.singleton(ORIGIN));
        }

        //Element blocker button in the page header, next to the incognito icon
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(chatWebView, readAsset("element_blocker.js"),
                    Collections.singleton(ORIGIN));
        }

        //Token and usage counter above the prompt box. The page asks for the tokenizer library once it needs an exact count.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addWebMessageListener(chatWebView, COUNTER_JS_OBJECT, Collections.singleton(ORIGIN),
                    (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                        if (isMainFrame) sendTokenizer();
                    });
            WebViewCompat.addDocumentStartJavaScript(chatWebView, readAsset("claude_counter.js"),
                    Collections.singleton(ORIGIN));
        }

        //System bars follow the page colour, which Claude switches between light and dark itself
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addWebMessageListener(chatWebView, THEME_JS_OBJECT, Collections.singleton(ORIGIN),
                    (view, message, sourceOrigin, isMainFrame, replyProxy) -> onPageColor(message.getData()));
            WebViewCompat.addDocumentStartJavaScript(chatWebView, readAsset("theme_sync.js"),
                    Collections.singleton(ORIGIN));
        }

        //Hides the page behind a cover until Claude has drawn its header and prompt box, so the app opens complete
        coverable = false;
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addWebMessageListener(chatWebView, READY_JS_OBJECT, Collections.singleton(ORIGIN),
                    (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                        if (!isMainFrame) return;
                        if ("2".equals(message.getData())) onShellReady();  //prompt box drawn, header may still be coming
                        else onPageReady();
                    });
            WebViewCompat.addDocumentStartJavaScript(chatWebView, readAsset("ready_signal.js"),
                    Collections.singleton(ORIGIN));
            coverable = true;
        }

        //Native feel: no tap flash, no text selection on buttons, a light tick on taps
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addWebMessageListener(chatWebView, HAPTIC_JS_OBJECT, Collections.singleton(ORIGIN),
                    (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                        if (isMainFrame && chatWebView != null) {
                            chatWebView.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK);
                        }
                    });
            WebViewCompat.addDocumentStartJavaScript(chatWebView, readAsset("native_feel.js"),
                    Collections.singleton(ORIGIN));
        }

        //Keeps the screen on while a reply streams. The page reports the stop button being shown.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
                && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addWebMessageListener(chatWebView, AWAKE_JS_OBJECT, Collections.singleton(ORIGIN),
                    (view, message, sourceOrigin, isMainFrame, replyProxy) -> {
                        if (isMainFrame) setKeepAwake("1".equals(message.getData()));
                    });
            WebViewCompat.addDocumentStartJavaScript(chatWebView, readAsset("keep_awake.js"),
                    Collections.singleton(ORIGIN));
        }

        //Set more options
        chatWebSettings = chatWebView.getSettings();
        //Enable some WebView features
        //Set once at startup and kept. Hides the WebView markers so Google sign-in is accepted.
        chatWebSettings.setUserAgentString(modUserAgent());
        hideWebViewIdentity(chatWebSettings);
        chatWebSettings.setJavaScriptEnabled(true);
        chatWebSettings.setCacheMode(WebSettings.LOAD_DEFAULT);
        chatWebSettings.setDomStorageEnabled(true);
        //Disable some WebView features
        chatWebSettings.setAllowContentAccess(false);
        chatWebSettings.setAllowFileAccess(false);
        chatWebSettings.setBuiltInZoomControls(false);
        chatWebSettings.setSupportZoom(false);  //no pinch or double tap zoom, like a native screen
        chatWebSettings.setDatabaseEnabled(false);
        chatWebSettings.setDisplayZoomControls(false);
        chatWebSettings.setSaveFormData(false);
        chatWebSettings.setGeolocationEnabled(false);
        chatWebSettings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        chatWebSettings.setSupportMultipleWindows(true);
        chatWebSettings.setJavaScriptCanOpenWindowsAutomatically(true);

        //Load Claude
        Uri start = viewTarget(getIntent());
        if (start != null) {
            urlToLoad = start.toString();
        } else if (savedInstanceState != null && !forceHome) {  //Android killed the app or its renderer in the background: back to the open chat
            String last = lastChat();
            if (last != null) urlToLoad = last;
        }
        forceHome = false;
        focusPromptPending = isAssistIntent(getIntent());
        if (coverable && coversPage(Uri.parse(urlToLoad))) showCover();
        chatWebView.loadUrl(urlToLoad);
    }

    //Hold the display awake while a reply streams. The page repeats "1" while it streams, and "0" when it is done.
    private void setKeepAwake(boolean on) {
        runOnUiThread(() -> {
            barHandler.removeCallbacks(awakeExpire);
            if (on) {
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                barHandler.postDelayed(awakeExpire, AWAKE_MAX_MS);
            } else {
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
        });
    }

    //The WebView user agent loses "wv" and "Version/", but the X-Requested-With header and the client hints still name the app and
    //"Android WebView". Send what Chrome on the same device sends instead.
    private void hideWebViewIdentity(WebSettings settings) {
        try {
            if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
                WebSettingsCompat.setRequestedWithHeaderOriginAllowList(settings, Collections.<String>emptySet());
            }
            if (WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA)) {
                WebSettingsCompat.setUserAgentMetadata(settings, chromeMetadata(settings.getUserAgentString()));
            }
        } catch (RuntimeException e) {
            Log.w(TAG, "[hideWebViewIdentity] failed", e);
        }
    }

    private static String firstGroup(String regex, String text) {
        Matcher m = Pattern.compile(regex).matcher(text);
        return m.find() ? m.group(1) : null;
    }

    private static UserAgentMetadata chromeMetadata(String ua) {
        UserAgentMetadata.Builder b = new UserAgentMetadata.Builder().setPlatform("Android").setMobile(true);
        String full = firstGroup("\\bChrome/(\\d+(?:\\.\\d+)*)", ua);
        if (full != null) {
            String major = full.contains(".") ? full.substring(0, full.indexOf('.')) : full;
            List<UserAgentMetadata.BrandVersion> brands = new ArrayList<>();
            brands.add(new UserAgentMetadata.BrandVersion.Builder().setBrand("Not/A)Brand").setMajorVersion("8").setFullVersion("8.0.0.0").build());
            brands.add(new UserAgentMetadata.BrandVersion.Builder().setBrand("Chromium").setMajorVersion(major).setFullVersion(full).build());
            brands.add(new UserAgentMetadata.BrandVersion.Builder().setBrand("Google Chrome").setMajorVersion(major).setFullVersion(full).build());
            b.setFullVersion(full).setBrandVersionList(brands);
        }
        //Mobile Chrome sends an empty architecture and the default bitness
        b.setArchitecture("").setBitness(UserAgentMetadata.BITNESS_DEFAULT);
        String platform = firstGroup("Android\\s+(\\d+(?:\\.\\d+)*)", ua);
        if (platform != null) b.setPlatformVersion(platform);
        String model = firstGroup("Android\\s+[\\d.]+;\\s*([^;)]+)", ua);
        if (model != null) {
            int at = model.indexOf(" Build/");
            if (at >= 0) model = model.substring(0, at);
            model = model.trim();
            if (!model.isEmpty()) b.setModel(model);
        }
        return b.build();
    }

    //Only the new chat and chat pages wait for the header and prompt box
    private static boolean coversPage(Uri uri) {
        String path = uri.getPath();
        return path == null || path.isEmpty() || path.equals("/") || path.startsWith("/new") || path.startsWith("/chat/");
    }

    private void showCover() {
        android.view.ViewGroup root = findViewById(R.id.root);
        android.widget.FrameLayout cover = new android.widget.FrameLayout(this);
        cover.setBackgroundColor(pageColor);
        cover.setClickable(true);  //taps must not reach the page underneath
        Bitmap shot = isHome(Uri.parse(urlToLoad)) ? homeSnapshot() : null;
        coverSnapshot = false;
        if (shot != null) {
            //The last home screen, so the app opens on what the page is about to show
            android.widget.ImageView view = new android.widget.ImageView(this);
            view.setScaleType(android.widget.ImageView.ScaleType.FIT_XY);
            view.setImageBitmap(shot);
            cover.addView(view, new android.widget.FrameLayout.LayoutParams(
                    android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT));
            coverSnapshot = true;
        } else {
            android.widget.ImageView logo = new android.widget.ImageView(this);
            logo.setImageResource(R.drawable.ic_launcher_foreground);
            int size = Math.round(getResources().getDisplayMetrics().density * 112);
            cover.addView(logo, new android.widget.FrameLayout.LayoutParams(size, size, android.view.Gravity.CENTER));
        }
        root.addView(cover, new android.widget.FrameLayout.LayoutParams(
                android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT));
        bootCover = cover;
        barHandler.postDelayed(coverTimeout, COVER_MAX_MS);
    }

    private void hideCover() {
        if (bootCover == null) return;
        final View cover = bootCover;
        bootCover = null;
        barHandler.removeCallbacks(coverTimeout);
        barHandler.removeCallbacks(shellReveal);
        cover.animate().alpha(0f).setDuration(140).withEndAction(() -> {
            android.view.ViewParent parent = cover.getParent();
            if (parent instanceof android.view.ViewGroup) ((android.view.ViewGroup) parent).removeView(cover);
        }).start();
    }

    //Claude draws its prompt box before the rest of the page has started
    private void onShellReady() {
        if (bootCover == null) return;
        if (coverSnapshot) {
            //The picture looks like the page, so keep it until the header is there, but let a tap through to the prompt box
            bootCover.setClickable(false);
            bootCover.setOnTouchListener((v, e) -> {
                if (e.getActionMasked() == MotionEvent.ACTION_DOWN) hideCover();
                return false;
            });
        } else {
            barHandler.postDelayed(shellReveal, SHELL_HOLD_MS);
        }
    }

    private void onPageReady() {
        hideCover();
        if (!snapTaken) {
            snapTaken = true;
            captureTries = 0;
            barHandler.postDelayed(this::captureHome, 900);
        }
    }

    private void retryCapture() {
        if (++captureTries < 6) barHandler.postDelayed(this::captureHome, 1500);
    }

    private static boolean isHome(Uri uri) {
        String path = uri.getPath();
        return path == null || path.isEmpty() || path.equals("/") || path.equals("/new") || path.equals("/new/");
    }

    //One picture per account and light or dark page
    private File snapshotFile(int color) {
        return new File(getCacheDir(), "home3_" + activeId + (isLight(color) ? "_l" : "_d") + ".jpg");  //home3: older pictures may show an open sidebar or a usage limit notice
    }

    private Bitmap homeSnapshot() {
        try {
            File f = snapshotFile(pageColor);
            if (!f.isFile() || System.currentTimeMillis() - f.lastModified() > 30L * 24 * 3600 * 1000) return null;
            Bitmap b = BitmapFactory.decodeFile(f.getAbsolutePath());
            if (b == null) return null;
            android.util.DisplayMetrics dm = getResources().getDisplayMetrics();
            boolean sameShape = Math.abs(b.getWidth() - dm.widthPixels) <= 2
                    && (b.getHeight() > b.getWidth()) == (dm.heightPixels > dm.widthPixels);
            return sameShape ? b : null;
        } catch (RuntimeException | OutOfMemoryError e) {
            Log.w(TAG, "[homeSnapshot] failed", e);
            return null;
        }
    }

    private boolean keyboardShown() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            android.view.WindowInsets in = getWindow().getDecorView().getRootWindowInsets();
            return in != null && in.isVisible(android.view.WindowInsets.Type.ime());
        }
        return false;
    }

    //Right after the home screen is ready and still empty: keep a picture of it for the next launch
    private void captureHome() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || chatWebView == null) return;
        if (!chatWebView.isShown() || popupView != null || bootCover != null || keyboardShown()
                || chatWebView.getProgress() < 100) {
            retryCapture();
            return;
        }
        String url = chatWebView.getUrl();
        if (url == null || !isHome(Uri.parse(url))) return;
        //Ask the page first: an open sidebar, sheet, menu or dialog must never become the launch picture
        chatWebView.evaluateJavascript("(function(){try{return window.__clClean?window.__clClean():0}catch(e){return 0}})()", value -> {
            if ("1".equals(value)) shootHome();
            else retryCapture();
        });
    }

    private void shootHome() {
        if (chatWebView == null || !chatWebView.isShown() || popupView != null || bootCover != null || keyboardShown()) return;
        String url = chatWebView.getUrl();
        if (url == null || !isHome(Uri.parse(url))) return;
        int w = chatWebView.getWidth();
        int h = chatWebView.getHeight();
        if (w < 16 || h < 16) return;
        int[] loc = new int[2];
        chatWebView.getLocationInWindow(loc);
        final Bitmap bmp;
        try {
            bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        } catch (OutOfMemoryError e) {
            return;
        }
        final File out = snapshotFile(pageColor);
        try {
            android.view.PixelCopy.request(getWindow(), new Rect(loc[0], loc[1], loc[0] + w, loc[1] + h), bmp,
                    result -> {
                        if (result == android.view.PixelCopy.SUCCESS && hasContent(bmp)) saveSnapshot(bmp, out);
                        else bmp.recycle();
                    }, barHandler);
        } catch (IllegalArgumentException e) {
            bmp.recycle();
        }
    }

    //A blank or half drawn page must not become the launch picture
    private static boolean hasContent(Bitmap b) {
        Bitmap s = Bitmap.createScaledBitmap(b, 54, 108, true);
        try {
            int first = s.getPixel(0, 0);
            for (int y = 0; y < s.getHeight(); y++) {
                for (int x = 0; x < s.getWidth(); x++) {
                    if (differs(first, s.getPixel(x, y))) return true;
                }
            }
            return false;
        } finally {
            if (s != b) s.recycle();
        }
    }

    private void saveSnapshot(final Bitmap bmp, final File out) {
        new Thread(() -> {
            File tmp = new File(out.getPath() + ".tmp");
            try (OutputStream os = new FileOutputStream(tmp)) {
                if (!bmp.compress(Bitmap.CompressFormat.JPEG, 85, os)) throw new IOException("compress failed");
            } catch (IOException e) {
                Log.w(TAG, "[saveSnapshot] failed", e);
                //noinspection ResultOfMethodCallIgnored
                tmp.delete();
                return;
            } finally {
                bmp.recycle();
            }
            //noinspection ResultOfMethodCallIgnored
            tmp.renameTo(out);
        }, "home-snapshot").start();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (chatWebView == null) return;
        boolean stale = leftAt != 0 && android.os.SystemClock.elapsedRealtime() - leftAt > STALE_MS;
        Uri target = viewTarget(intent);
        if (target != null || isAssistIntent(intent)) {  //opened for a link or the prompt: not the home page reset
            leftAt = 0;
            exitedByBack = false;
        }
        if (target != null) {
            closePopup();
            chatWebView.loadUrl(target.toString());
        } else if (isAssistIntent(intent)) {
            if (stale) {
                focusPromptPending = true;
                loadFresh(true);
            } else {
                focusPrompt();
            }
        }
    }

    //A claude.ai link (e.g. the sign-in link from the email) opened with this app
    private static Uri viewTarget(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return null;
        Uri u = intent.getData();
        if (u == null || !"https".equals(u.getScheme()) || u.getHost() == null) return null;
        String h = u.getHost();
        return h.equals("claude.ai") || h.endsWith(".claude.ai") ? u : null;
    }

    private static boolean isInApp(Uri uri) {
        String scheme = uri.getScheme();
        if (scheme == null) return true;
        if (!"https".equals(scheme) && !"http".equals(scheme)) {
            return "about".equals(scheme) || "blob".equals(scheme) || "data".equals(scheme) || "javascript".equals(scheme);
        }
        String host = uri.getHost();
        if (host == null) return true;
        for (String h : IN_APP_HOSTS) {
            if (host.equals(h) || host.endsWith("." + h)) return true;
        }
        return false;
    }

    //Returns true when the request was handed to another app
    private boolean routeExternal(WebResourceRequest request, boolean popup) {
        Uri uri = request.getUrl();
        if (isInApp(uri)) return false;
        boolean redirect = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && request.isRedirect();
        if (redirect) return false;
        if (!popup && !request.hasGesture()) return false;
        openExternal(uri);
        if (popup) barHandler.post(() -> closePopup());
        return true;
    }

    private void openExternal(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (android.content.ActivityNotFoundException e) {
            Toast.makeText(context, R.string.no_app_for_link, Toast.LENGTH_SHORT).show();
        }
    }

    private WebView popupView = null;

    private boolean openPopup(android.os.Message resultMsg) {
        closePopup();
        WebView popup = new WebView(context);
        applyProfile(popup);  //a popup has to use the profile of the page that opened it, set before any other call
        WebSettings ps = popup.getSettings();
        ps.setJavaScriptEnabled(true);
        ps.setDomStorageEnabled(true);
        ps.setAllowContentAccess(false);
        ps.setAllowFileAccess(false);
        ps.setSaveFormData(false);
        ps.setUserAgentString(chatWebSettings.getUserAgentString());
        hideWebViewIdentity(ps);
        popup.setBackgroundColor(pageColor);
        chatCookieManager.setAcceptThirdPartyCookies(popup, true);
        popup.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return routeExternal(request, true);
            }

            @TargetApi(Build.VERSION_CODES.O)
            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                barHandler.post(() -> closePopup());
                return true;
            }
        });
        popup.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onCloseWindow(WebView window) {
                barHandler.post(() -> closePopup());
            }
        });
        android.view.ViewGroup root = findViewById(R.id.root);
        root.addView(popup, new android.widget.FrameLayout.LayoutParams(
                android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT));
        popupView = popup;
        WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
        transport.setWebView(popup);
        resultMsg.sendToTarget();
        return true;
    }

    private void closePopup() {
        if (popupView == null) return;
        WebView popup = popupView;
        popupView = null;
        android.view.ViewParent parent = popup.getParent();
        if (parent instanceof android.view.ViewGroup) ((android.view.ViewGroup) parent).removeView(popup);
        popup.stopLoading();
        popup.destroy();
        if (chatCookieManager != null) chatCookieManager.flush();
    }

    private static boolean isAssistIntent(Intent intent) {
        return intent != null && Intent.ACTION_ASSIST.equals(intent.getAction());
    }

    //Opened from the home long-press: put the cursor in the prompt box, the page may still be rendering
    private void focusPrompt() {
        chatWebView.evaluateJavascript("(function(){var n=0;(function t(){"
                + "var e=document.querySelector('[data-testid=\"chat-input\"],div.ProseMirror[contenteditable=\"true\"],#static-composer-input,textarea');"
                + "if(e){e.focus();return;}if(++n<60)setTimeout(t,250);})();})();", null);
    }

    private boolean isNight() {
        return (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
                == android.content.res.Configuration.UI_MODE_NIGHT_YES;
    }

    //Last page colour per system theme, so the bars are right before the page has loaded
    private int savedBarColor() {
        boolean night = isNight();
        return getSharedPreferences(PREFS, MODE_PRIVATE)
                .getInt(night ? "bar_dark" : "bar_light", night ? 0xFF191919 : 0xFFFFFFFF);
    }

    private void onPageColor(String css) {
        int color = parseCssColor(css);
        if (color == 0) return;
        pageColor = color;
        if (chatWebView != null) chatWebView.setBackgroundColor(color);
        getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                .putInt(isNight() ? "bar_dark" : "bar_light", color).apply();
        applySystemBars(color, navFor(color));
        scheduleBarSample();
    }

    private static int parseCssColor(String css) {
        if (css == null) return 0;
        java.util.regex.Matcher m = java.util.regex.Pattern
                .compile("rgba?\\(\\s*(\\d+)[,\\s]+(\\d+)[,\\s]+(\\d+)(?:[,/\\s]+([\\d.]+))?\\s*\\)").matcher(css);
        if (!m.find()) return 0;
        try {
            if (m.group(4) != null && Float.parseFloat(m.group(4)) < 0.5f) return 0;  //transparent
            return 0xFF000000 | ((Integer.parseInt(m.group(1)) & 0xFF) << 16)
                    | ((Integer.parseInt(m.group(2)) & 0xFF) << 8) | (Integer.parseInt(m.group(3)) & 0xFF);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static boolean isLight(int color) {
        return (android.graphics.Color.red(color) * 299 + android.graphics.Color.green(color) * 587
                + android.graphics.Color.blue(color) * 114) / 1000 > 140;
    }

    private static int navFor(int page) {
        return page;  //Claude uses one surface colour for the page and the composer area
    }

    private static boolean differs(int a, int b) {
        return Math.abs(android.graphics.Color.red(a) - android.graphics.Color.red(b)) >= 4
                || Math.abs(android.graphics.Color.green(a) - android.graphics.Color.green(b)) >= 4
                || Math.abs(android.graphics.Color.blue(a) - android.graphics.Color.blue(b)) >= 4;
    }

    private void scheduleBarSample() {
        barDeadline = android.os.SystemClock.uptimeMillis() + 1000;
        if (barLoop) return;
        barLoop = true;
        barHandler.post(barSampler);
    }

    private static int lum(int c) {
        return android.graphics.Color.red(c) * 299 + android.graphics.Color.green(c) * 587 + android.graphics.Color.blue(c) * 114;
    }

    private static int approach(int cur, int target) {
        if (cur == 0 || cur == target) return target;
        int out = 0xFF000000;
        for (int shift = 16; shift >= 0; shift -= 8) {
            int c = (cur >> shift) & 0xFF;
            int t = (target >> shift) & 0xFF;
            int d = t - c;
            out |= (Math.abs(d) <= 2 ? t : c + d / 2) << shift;
        }
        return out;
    }

    private static int dimmed(int base, int top, int page) {
        int out = 0xFF000000;
        for (int shift = 16; shift >= 0; shift -= 8) {
            float f = Math.min(1f, ((top >> shift) & 0xFF) / (float) Math.max(1, (page >> shift) & 0xFF));
            out |= Math.round(((base >> shift) & 0xFF) * f) << shift;
        }
        return out;
    }

    private void barStep(int targetStatus, int targetNav) {
        long now = android.os.SystemClock.uptimeMillis();
        if (targetStatus != barTargetStatus || targetNav != barTargetNav) {
            barTargetStatus = targetStatus;
            barTargetNav = targetNav;
            barDeadline = Math.max(barDeadline, now + 400);
        }
        int status = approach(lastStatusColor, targetStatus);
        int nav = approach(lastNavColor, targetNav);
        applySystemBars(status, nav);
        barSampling = false;
        if (now < barDeadline || status != targetStatus || nav != targetNav) {
            barHandler.postDelayed(barSampler, 40);
        } else {
            barLoop = false;
        }
    }

    private interface PixelListener {
        void onPixel(int color);
    }

    private void samplePixel(int x, int y, PixelListener listener) {
        try {
            android.view.PixelCopy.request(getWindow(), new Rect(x, y, x + 1, y + 1), barPixel,
                    result -> listener.onPixel(result == android.view.PixelCopy.SUCCESS
                            ? (barPixel.getPixel(0, 0) | 0xFF000000) : 0),
                    barHandler);
        } catch (IllegalArgumentException e) {
            listener.onPixel(0);
        }
    }

    private void sampleBars() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || chatWebView == null
                || !chatWebView.isShown() || chatWebView.getWidth() < 16 || chatWebView.getHeight() < 16) {
            barLoop = false;
            return;
        }
        if (barSampling) {
            barHandler.postDelayed(barSampler, 40);
            return;
        }
        if (barPixel == null) barPixel = android.graphics.Bitmap.createBitmap(1, 1, android.graphics.Bitmap.Config.ARGB_8888);
        int[] loc = new int[2];
        chatWebView.getLocationInWindow(loc);
        final int x = loc[0] + 6;
        final int topY = loc[1] + 3;
        final int bottomY = loc[1] + chatWebView.getHeight() - 3;
        barSampling = true;
        samplePixel(x, topY, top -> {
            if (top == 0) {
                barSampling = false;
                barLoop = false;
                return;
            }
            if (!differs(top, pageColor)) {
                barStep(pageColor, navFor(pageColor));
                return;
            }
            samplePixel(x, bottomY, bottom -> {
                int estimate = dimmed(navFor(pageColor), top, pageColor);
                barStep(top, bottom != 0 && lum(bottom) > lum(estimate) ? bottom : estimate);
            });
        });
    }

    private static final class BarsBackground extends android.graphics.drawable.Drawable {
        private final View root;
        private final int top;
        private final int bottom;
        private final android.graphics.Paint paint = new android.graphics.Paint();

        BarsBackground(View root, int top, int bottom) {
            this.root = root;
            this.top = top;
            this.bottom = bottom;
        }

        @Override
        public void draw(android.graphics.Canvas canvas) {
            Rect b = getBounds();
            int inset = root == null ? 0 : root.getPaddingBottom();
            paint.setColor(top);
            canvas.drawRect(b.left, b.top, b.right, b.bottom - inset, paint);
            paint.setColor(bottom);
            canvas.drawRect(b.left, b.bottom - inset, b.right, b.bottom, paint);
        }

        @Override
        public void setAlpha(int alpha) {
        }

        @Override
        public void setColorFilter(android.graphics.ColorFilter colorFilter) {
        }

        @SuppressWarnings("deprecation")
        @Override
        public int getOpacity() {
            return android.graphics.PixelFormat.OPAQUE;
        }
    }

    @SuppressWarnings("deprecation")
    private void applySystemBars(int status, int nav) {
        if (status == lastStatusColor && nav == lastNavColor) return;
        lastStatusColor = status;
        lastNavColor = nav;
        int light = (isLight(status) ? 1 : 0) | (isLight(nav) ? 2 : 0);
        boolean appearanceChanged = light != lastLight;
        lastLight = light;
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setBackgroundDrawable(new BarsBackground(chatWebView == null ? null : (View) chatWebView.getParent(), status, nav));
        window.setStatusBarColor(status);
        window.setNavigationBarColor(nav);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) window.setNavigationBarContrastEnforced(false);

        if (!appearanceChanged) return;
        boolean lightStatus = isLight(status);
        boolean lightNav = isLight(nav);
        View decor = window.getDecorView();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            android.view.WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                int s = android.view.WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS;
                int n = android.view.WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(lightStatus ? s : 0, s);
                controller.setSystemBarsAppearance(lightNav ? n : 0, n);
            }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            int flags = decor.getSystemUiVisibility();
            flags = lightStatus ? flags | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : flags & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                flags = lightNav ? flags | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : flags & ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
            decor.setSystemUiVisibility(flags);
        }
    }

    @Override
    public boolean dispatchTouchEvent(android.view.MotionEvent ev) {
        int action = ev.getActionMasked();
        if (action == android.view.MotionEvent.ACTION_UP || action == android.view.MotionEvent.ACTION_CANCEL) scheduleBarSample();
        return super.dispatchTouchEvent(ev);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getAction() == KeyEvent.ACTION_UP) scheduleBarSample();
        return super.dispatchKeyEvent(event);
    }

    @Override
    protected void onStop() {
        leftAt = android.os.SystemClock.elapsedRealtime();
        saveLastChat();
        super.onStop();
    }

    private void saveLastChat() {
        if (chatWebView == null) return;
        String u = chatWebView.getUrl();
        if (u == null) return;
        boolean chat = u.startsWith("https://claude.ai/chat/") && u.length() > "https://claude.ai/chat/".length();
        android.content.SharedPreferences.Editor e = getSharedPreferences(PREFS, MODE_PRIVATE).edit();
        if (chat) e.putString(LAST_CHAT + activeId, u);
        else e.remove(LAST_CHAT + activeId);
        e.apply();
    }

    private String lastChat() {
        String u = getSharedPreferences(PREFS, MODE_PRIVATE).getString(LAST_CHAT + activeId, null);
        return u != null && u.startsWith("https://claude.ai/chat/") ? u : null;
    }

    //Back on screen after the app was out of sight: the page stays as it was, with the sidebar closed.
    //Only leaving with the back button makes the next open start on the home page.
    @Override
    protected void onRestart() {
        super.onRestart();
        if (leftAt == 0 || chatWebView == null) {
            exitedByBack = false;
            return;
        }
        long away = android.os.SystemClock.elapsedRealtime() - leftAt;
        boolean reset = exitedByBack;
        leftAt = 0;
        exitedByBack = false;
        if (away > STALE_MS) loadFresh(reset);
        else if (reset) openHome();
        else if (away > AWAY_SIDEBAR_MS) closeSidebarInPage(false);
    }

    //Away for a long time: the page in memory is old, so it is loaded again from Claude
    private void loadFresh(boolean home) {
        closePopup();
        String current = chatWebView.getUrl();
        boolean claude = current != null && current.startsWith(ORIGIN);
        if (home || (claude && isHome(Uri.parse(current)))) {
            urlToLoad = HOME_URL;
            clearHistoryPending = true;
            if (coverable && bootCover == null) showCover();
            chatWebView.loadUrl(HOME_URL);
            return;
        }
        if (!claude) return;  //sign-in on another site: leave it alone
        Uri uri = Uri.parse(current);
        String path = uri.getPath() == null ? "" : uri.getPath();
        for (String p : new String[]{"/login", "/logout", "/magic-link", "/sso", "/oauth", "/onboarding", "/setup-"}) {
            if (path.startsWith(p)) return;  //one time links must not be replayed
        }
        urlToLoad = current;
        if (coverable && bootCover == null && coversPage(uri)) showCover();
        chatWebView.reload();
    }

    private void openHome() {
        closePopup();
        String current = chatWebView.getUrl();
        if (current != null && current.startsWith("https://claude.ai") && isHome(Uri.parse(current))) {
            closeSidebarInPage(true);  //already on the home page: keep it and its prompt, close the sidebar
            return;
        }
        urlToLoad = HOME_URL;
        clearHistoryPending = true;
        if (coverable && bootCover == null) showCover();
        chatWebView.loadUrl(HOME_URL);
    }

    private void closeSidebarInPage(boolean onHome) {
        if (onHome && coverable && bootCover == null) {
            urlToLoad = HOME_URL;
            showCover();  //the last home screen hides the sidebar while it slides shut
            barHandler.postDelayed(this::hideCover, 450);
        }
        chatWebView.evaluateJavascript("(function(){try{return window.__clHome?window.__clHome():0}catch(e){return 0}})()", null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        scheduleBarSample();
    }

    @Override
    protected void onDestroy() {
        closePopup();
        barHandler.removeCallbacksAndMessages(null);
        if (chatCookieManager != null) chatCookieManager.flush();
        if (chatWebView != null) {  //release the profile, an account switch starts a new WebView
            WebView old = chatWebView;
            chatWebView = null;
            android.view.ViewParent parent = old.getParent();
            if (parent instanceof android.view.ViewGroup) ((android.view.ViewGroup) parent).removeView(old);
            old.stopLoading();
            old.destroy();
        }
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (popupView != null) {
            if (popupView.canGoBack()) popupView.goBack();
            else closePopup();
            return;
        }
        if (chatWebView == null) {
            finish();
            return;
        }
        //The page closes its own layers first: sheets, menus, the sidebar. Otherwise go back or leave.
        final boolean[] answered = {false};
        chatWebView.evaluateJavascript("(function(){try{return window.__clBack?window.__clBack():0}catch(e){return 0}})()", value -> {
            if (answered[0]) return;
            answered[0] = true;
            if (!"1".equals(value)) goBackOrExit();
        });
        barHandler.postDelayed(() -> {  //a page that does not answer must not trap the button
            if (answered[0]) return;
            answered[0] = true;
            goBackOrExit();
        }, 350);
    }

    private void goBackOrExit() {
        if (chatWebView == null) {
            finish();
            return;
        }
        String current = chatWebView.getUrl();
        if (chatWebView.canGoBack() && current != null && !current.equals("about:blank")) {
            chatWebView.goBack();
        } else {
            exitedByBack = true;
            moveTaskToBack(true);  //keep the WebView alive, so the next open resumes instead of loading
        }
    }

    //Runs the tokenizer library in the current page, then tells the counter to count again. The library is downloaded on first use.
    private void sendTokenizer() {
        if (!tokenizerLoading.compareAndSet(false, true)) return;
        final android.content.Context appContext = getApplicationContext();
        new Thread(() -> {
            String lib = TokenizerLib.get(appContext);
            barHandler.post(() -> {
                tokenizerLoading.set(false);
                if (lib == null || chatWebView == null || isFinishing()) return;
                String url = chatWebView.getUrl();
                if (url == null || !url.startsWith(ORIGIN)) return;
                chatWebView.evaluateJavascript(lib + "\n;try{window.__ccTok&&window.__ccTok()}catch(e){}", null);
            });
        }, "tokenizer-lib").start();
    }

    private String readAsset(String name) {
        try (java.io.InputStream in = getAssets().open(name)) {
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int read;
            while ((read = in.read(buffer)) > 0) out.write(buffer, 0, read);
            return out.toString("UTF-8");
        } catch (IOException e) {
            Log.e(TAG, "[readAsset] " + name, e);
            return "";
        }
    }

    //A blob URL only exists inside the page that created it, so the page reads it and posts the bytes back
    private void downloadBlob(String url, String filename, String mimetype) {
        if (!url.startsWith("blob:" + ORIGIN + "/") || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            Log.w(TAG, "[downloadBlob] Unsupported blob download: " + url);
            Toast.makeText(context, R.string.download_failed, Toast.LENGTH_SHORT).show();
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            pendingBlobDownload = new String[]{url, filename, mimetype};
            requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, STORAGE_PERMISSION_REQUEST_CODE);
            return;
        }
        Log.d(TAG, "[downloadBlob] " + url);
        String js = "(function(){" +
                "var post=function(m){" + DOWNLOAD_JS_OBJECT + ".postMessage(JSON.stringify(m));};" +
                "fetch(" + JSONObject.quote(url) + ")" +
                ".then(function(r){return r.blob();})" +
                ".then(function(b){" +
                "var fr=new FileReader();" +
                "fr.onload=function(){post({name:(window.__clDlNames&&window.__clDlNames[" + JSONObject.quote(url) + "])||" + JSONObject.quote(filename == null ? "" : filename) +
                ",type:b.type||" + JSONObject.quote(mimetype == null ? "" : mimetype) + ",data:fr.result});};" +
                "fr.onerror=function(){post({error:String(fr.error)});};" +
                "fr.readAsDataURL(b);})" +
                ".catch(function(e){post({error:String(e)});});" +
                "})();";
        chatWebView.evaluateJavascript(js, null);
    }

    private void onBlobReceived(String json) {
        new Thread(() -> {  //decoding and writing a large image would block the UI thread
            try {
                JSONObject blob = new JSONObject(json);
                if (blob.has("error")) throw new IOException(blob.getString("error"));
                String mimetype = blob.optString("type");
                String data = blob.getString("data");
                byte[] bytes = Base64.decode(data.substring(data.indexOf(',') + 1), Base64.DEFAULT);
                String filename = blobFilename(blob.optString("name"), mimetype);
                String saved = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                        ? saveToMediaStore(bytes, filename, mimetype)
                        : saveToDownloadsDir(bytes, filename, mimetype);
                runOnUiThread(() -> Toast.makeText(context, getString(R.string.download_saved) + "\n" + saved, Toast.LENGTH_SHORT).show());
            } catch (Exception e) {
                Log.e(TAG, "[onBlobReceived] Saving blob failed", e);
                runOnUiThread(() -> Toast.makeText(context, R.string.download_failed, Toast.LENGTH_SHORT).show());
            }
        }).start();
    }

    private static String blobFilename(String name, String mimetype) {
        name = name.replaceAll("[/\\\\:]", "_");  //never let the page pick a directory
        if (name.isEmpty() || name.startsWith(".")) {
            name = "Claude_" + new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new Date());
        }
        String extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(mimetype);
        if (extension != null && !name.contains(".")) name += "." + extension;
        return name;
    }

    //---- Download names: a taken name gets a number before the extension, patch2.py -> patch2(1).py

    private static String[] splitName(String filename) {
        String lower = filename.toLowerCase(Locale.ROOT);
        for (String two : new String[]{".tar.gz", ".tar.bz2", ".tar.xz", ".tar.zst"}) {
            if (lower.endsWith(two) && filename.length() > two.length()) {
                int at = filename.length() - two.length();
                return new String[]{filename.substring(0, at), filename.substring(at)};
            }
        }
        int dot = filename.lastIndexOf('.');
        return dot > 0 ? new String[]{filename.substring(0, dot), filename.substring(dot)} : new String[]{filename, ""};
    }

    private static String numberedName(String filename, int n) {
        String[] part = splitName(filename);
        return part[0] + "(" + n + ")" + part[1];
    }

    //The first name that is free in Downloads: the file name itself, then name(1).ext, name(2).ext
    private String freeDownloadName(String filename) {
        String name = filename;
        for (int i = 1; i <= 500 && downloadNameTaken(name); i++) name = numberedName(filename, i);
        return name;
    }

    private boolean downloadNameTaken(String name) {
        try {
            File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            if (new File(dir, name).exists()) return true;
        } catch (RuntimeException ignored) {
        }
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && mediaStoreHasDownload(name);
    }

    @TargetApi(Build.VERSION_CODES.Q)
    private boolean mediaStoreHasDownload(String name) {
        Uri collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        try (Cursor cursor = getContentResolver().query(collection, new String[]{MediaStore.MediaColumns._ID},
                MediaStore.MediaColumns.DISPLAY_NAME + "=? AND " + MediaStore.MediaColumns.RELATIVE_PATH + "=?",
                new String[]{name, Environment.DIRECTORY_DOWNLOADS + "/"}, null)) {
            return cursor != null && cursor.moveToFirst();
        } catch (Exception e) {
            return false;
        }
    }

    //MediaStore renames a clash itself, to "name.ext (1)" when the type does not fit the extension, else to "name (1).ext"
    private static boolean renamedByProvider(String actual, String name) {
        String[] part = splitName(name);
        return actual.matches(Pattern.quote(name) + " \\(\\d+\\)")
                || actual.matches(Pattern.quote(part[0]) + " \\(\\d+\\)" + Pattern.quote(part[1]));
    }

    @TargetApi(Build.VERSION_CODES.Q)
    private String saveToMediaStore(byte[] bytes, String filename, String mimetype) throws IOException {
        ContentResolver resolver = getContentResolver();
        Uri collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        String name = freeDownloadName(filename);
        Uri item = null;
        for (int i = 1; i <= 200; i++) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, name);
            values.put(MediaStore.Downloads.MIME_TYPE, mimetype.isEmpty() ? "application/octet-stream" : mimetype);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            item = resolver.insert(collection, values);
            if (item == null) throw new IOException("MediaStore insert failed for " + name);
            String actual = queryDisplayName(resolver, item);
            if (actual == null || !renamedByProvider(actual, name)) break;
            //A file with this name exists that the app cannot see: try the next number instead of keeping the provider's name
            resolver.delete(item, null, null);
            item = null;
            name = numberedName(filename, i);
        }
        if (item == null) throw new IOException("No free file name for " + filename);
        try (OutputStream out = resolver.openOutputStream(item)) {
            if (out == null) throw new IOException("Cannot open " + item);
            out.write(bytes);
        } catch (IOException e) {
            resolver.delete(item, null, null);
            throw e;
        }
        ContentValues done = new ContentValues();
        done.put(MediaStore.Downloads.IS_PENDING, 0);
        resolver.update(item, done, null, null);
        String saved = queryDisplayName(resolver, item);
        return saved != null ? saved : name;
    }

    @TargetApi(Build.VERSION_CODES.Q)
    private static String queryDisplayName(ContentResolver resolver, Uri item) {
        try (Cursor cursor = resolver.query(item, new String[]{MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) return cursor.getString(0);
        } catch (Exception ignored) {
        }
        return null;
    }

    private String saveToDownloadsDir(byte[] bytes, String filename, String mimetype) throws IOException {
        File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Cannot create " + dir);
        File file = new File(dir, filename);
        for (int i = 1; file.exists() && i <= 500; i++) file = new File(dir, numberedName(filename, i));  //do not overwrite
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(bytes);
        }
        MediaScannerConnection.scanFile(context, new String[]{file.getAbsolutePath()},
                mimetype.isEmpty() ? null : new String[]{mimetype}, null);
        return file.getName();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent intent) {
        super.onActivityResult(requestCode, resultCode, intent);
        leftAt = 0;  //back from a picker: the page waits for its result, so it stays as it is
        exitedByBack = false;
        if (requestCode == FILE_CHOOSER_REQUEST_CODE || requestCode == CAMERA_REQUEST_CODE) {
            File photo = cameraFile;
            Uri photoUri = cameraUri;
            cameraFile = null;
            cameraUri = null;
            if (mUploadMessage == null) return;
            Uri[] result;
            if (requestCode == CAMERA_REQUEST_CODE) {
                boolean taken = resultCode == RESULT_OK && photo != null && photo.length() > 0;
                result = taken ? new Uri[]{photoUri} : null;
                if (!taken && photo != null) {
                    //noinspection ResultOfMethodCallIgnored
                    photo.delete();
                }
            } else {
                result = pickedUris(resultCode, intent);
            }
            mUploadMessage.onReceiveValue(result);
            mUploadMessage = null;
            if (result == null && chatWebView != null) {  //closes the Add sheet that is still open behind the picker
                chatWebView.evaluateJavascript("window.__clChooserCancelled&&window.__clChooserCancelled()", null);
            }
        }
    }

    //parseResult() only reads Intent.getData(), which pickers leave empty for a multi selection, so read ClipData here
    @SuppressWarnings("deprecation")
    private static Uri[] pickedUris(int resultCode, Intent intent) {
        if (resultCode != RESULT_OK || intent == null) return null;
        java.util.LinkedHashSet<Uri> found = new java.util.LinkedHashSet<>();
        ClipData clip = intent.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                ClipData.Item item = clip.getItemAt(i);
                Uri uri = item.getUri();
                if (uri == null && item.getIntent() != null) uri = item.getIntent().getData();
                if (uri != null) found.add(uri);
            }
        }
        if (found.isEmpty() && intent.getData() != null) found.add(intent.getData());
        if (found.isEmpty()) {  //a few pickers return the selection as EXTRA_STREAM
            try {
                ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (list != null) {
                    for (Uri uri : list) if (uri != null) found.add(uri);
                }
                if (found.isEmpty()) {
                    Object one = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                    if (one instanceof Uri) found.add((Uri) one);
                }
            } catch (RuntimeException e) {
                Log.w(TAG, "[pickedUris] EXTRA_STREAM unreadable", e);
            }
        }
        if (found.isEmpty()) {
            Uri[] parsed = WebChromeClient.FileChooserParams.parseResult(resultCode, intent);
            return parsed != null && parsed.length > 0 ? parsed : null;
        }
        return found.toArray(new Uri[0]);
    }

    @Override
    public void onCreateContextMenu(ContextMenu menu, View v, ContextMenu.ContextMenuInfo menuInfo) {
        super.onCreateContextMenu(menu, v, menuInfo);
        WebView.HitTestResult result = chatWebView.getHitTestResult();
        String url = "";
        if (result.getExtra() != null) {
            if (result.getType() == IMAGE_TYPE) {
                url = result.getExtra();
                if (url.startsWith("blob:")) {
                    downloadBlob(url, null, null);
                    return;
                }
                Uri source = Uri.parse(url);
                DownloadManager.Request request = new DownloadManager.Request(source);
                request.addRequestHeader("Cookie", chatCookieManager.getCookie(url));
                request.addRequestHeader("Accept", "text/html, application/xhtml+xml, *" + "/" + "*");
                request.addRequestHeader("Accept-Language", "en-US,en;q=0.9");
                request.addRequestHeader("Referer", url);
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED); //Notify client once download is completed!
                String filename = freeDownloadName(URLUtil.guessFileName(url, null, "image/jpeg"));
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);
                Toast.makeText(this, getString(R.string.download) + "\n" + filename, Toast.LENGTH_SHORT).show();
                DownloadManager dm = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                assert dm != null;
                dm.enqueue(request);
            }
        }
    }

    public String modUserAgent() {
        return WebSettings.getDefaultUserAgent(context)
                .replace("; wv", "")
                .replaceAll("Version/[\\d.]+\\s", "");
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (requestCode == 123) {
            if (pendingPermissionRequest != null) {  //answer the WebView request that was waiting for this
                if (granted) pendingPermissionRequest.grant(pendingPermissionRequest.getResources());
                else pendingPermissionRequest.deny();
                pendingPermissionRequest = null;
            }
            if (!granted) {
                Toast.makeText(context, R.string.mic_permission_denied, Toast.LENGTH_SHORT).show();
            }
        }
        if (requestCode == STORAGE_PERMISSION_REQUEST_CODE) {
            String[] download = pendingBlobDownload;
            pendingBlobDownload = null;
            if (granted && download != null) downloadBlob(download[0], download[1], download[2]);
            else Toast.makeText(context, R.string.download_failed, Toast.LENGTH_SHORT).show();
        }
    }


    //---- File chooser: Camera, Photos and Files tiles of the Add sheet

    //The tile sets the hint right before it opens the page's own upload flow, so it only counts for a short time
    private String takeChooserHint() {
        String kind = chooserHint;
        boolean fresh = android.os.SystemClock.uptimeMillis() - chooserHintAt < 15000;
        chooserHint = null;
        return fresh ? kind : null;
    }

    private boolean launchChooser(Intent intent) {
        try {
            startActivityForResult(intent, FILE_CHOOSER_REQUEST_CODE);
            return true;
        } catch (RuntimeException e) {  //ActivityNotFoundException or a picker that refuses the extras
            Log.w(TAG, "[launchChooser] " + intent.getAction(), e);
            return false;
        }
    }

    //The Files app, showing images
    private static Intent photoIntent(boolean multiple) {
        Intent get = new Intent(Intent.ACTION_GET_CONTENT);
        get.addCategory(Intent.CATEGORY_OPENABLE);
        get.setType("image/*");
        if (multiple) get.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        return get;
    }

    private static boolean acceptsImages(String[] types) {
        if (types == null || types.length == 0) return true;
        for (String type : types) {
            String t = type == null ? "" : type.trim().toLowerCase(Locale.ROOT);
            if (t.isEmpty() || t.equals("*/*") || t.startsWith("image/")
                    || t.matches("\\.(jpe?g|png|webp|gif|heic|heif)")) return true;
        }
        return false;
    }

    //The photo goes to the app cache and is handed to the page as a content URI
    private boolean launchCamera() {
        try {
            File dir = new File(getCacheDir(), "camera");
            if (!dir.isDirectory() && !dir.mkdirs()) return false;
            File[] stale = dir.listFiles();
            long limit = System.currentTimeMillis() - 24L * 3600 * 1000;
            if (stale != null) {
                for (File f : stale) {
                    //noinspection ResultOfMethodCallIgnored
                    if (f.lastModified() < limit) f.delete();
                }
            }
            String stamp = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new Date());
            File file = File.createTempFile("IMG_" + stamp + "_", ".jpg", dir);
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", file);
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, uri);
            intent.setClipData(ClipData.newRawUri("", uri));
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            cameraFile = file;
            cameraUri = uri;
            startActivityForResult(intent, CAMERA_REQUEST_CODE);
            return true;
        } catch (IOException | RuntimeException e) {
            Log.w(TAG, "[launchCamera] failed", e);
            cameraFile = null;
            cameraUri = null;
            return false;
        }
    }

    //---- Accounts

    private Boolean multiProfile = null;

    private boolean profilesSupported() {
        if (multiProfile == null) multiProfile = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE);
        return multiProfile;
    }

    private static JSONObject newAccount(String id, String profile) {
        JSONObject a = new JSONObject();
        try {
            a.put("id", id);
            a.put("profile", profile);
            a.put("name", "");
            a.put("email", "");
        } catch (JSONException ignored) {
        }
        return a;
    }

    private JSONObject findAccount(String id) {
        for (int i = 0; i < accounts.length(); i++) {
            JSONObject a = accounts.optJSONObject(i);
            if (a != null && a.optString("id").equals(id)) return a;
        }
        return null;
    }

    private void saveAccounts() {
        getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                .putString("accounts", accounts.toString())
                .putString("active_account", activeId)
                .apply();
    }

    //The first account is the WebView's default profile, so an existing sign-in is kept
    private void loadAccounts() {
        android.content.SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        try {
            accounts = new JSONArray(sp.getString("accounts", "[]"));
        } catch (JSONException e) {
            accounts = new JSONArray();
        }
        if (accounts.length() == 0) {
            accounts = new JSONArray();
            accounts.put(newAccount("a0", DEFAULT_PROFILE));
        }
        activeId = sp.getString("active_account", "a0");
        JSONObject active = findAccount(activeId);
        if (active == null) {
            active = accounts.optJSONObject(0);
            activeId = active.optString("id");
        }
        activeProfile = profilesSupported() ? active.optString("profile", DEFAULT_PROFILE) : DEFAULT_PROFILE;
        saveAccounts();
    }

    //Has to run before the WebView loads anything. A popup needs the profile of the page that opened it.
    private boolean applyProfile(WebView view) {
        if (!profilesSupported() || DEFAULT_PROFILE.equals(activeProfile)) return true;
        try {
            WebViewCompat.setProfile(view, activeProfile);
            return true;
        } catch (RuntimeException e) {
            Log.w(TAG, "[applyProfile] " + activeProfile, e);
            if (view == chatWebView) {  //never let another account sign in on the default profile
                for (int i = 0; i < accounts.length(); i++) {
                    JSONObject a = accounts.optJSONObject(i);
                    if (a != null && DEFAULT_PROFILE.equals(a.optString("profile", DEFAULT_PROFILE))) {
                        activeId = a.optString("id");
                        break;
                    }
                }
                activeProfile = DEFAULT_PROFILE;
                saveAccounts();
                Toast.makeText(context, R.string.account_failed, Toast.LENGTH_LONG).show();
            }
            return false;
        }
    }

    private CookieManager cookieManager() {
        if (profilesSupported() && !DEFAULT_PROFILE.equals(activeProfile)) {
            try {
                return ProfileStore.getInstance().getOrCreateProfile(activeProfile).getCookieManager();
            } catch (RuntimeException e) {
                Log.w(TAG, "[cookieManager] " + activeProfile, e);
            }
        }
        return CookieManager.getInstance();
    }

    private String accountsJson() {
        JSONObject out = new JSONObject();
        try {
            JSONArray list = new JSONArray();
            for (int i = 0; i < accounts.length(); i++) {
                JSONObject a = accounts.optJSONObject(i);
                if (a == null) continue;
                JSONObject item = new JSONObject();
                item.put("id", a.optString("id"));
                item.put("name", a.optString("name"));
                item.put("email", a.optString("email"));
                list.put(item);
            }
            out.put("active", activeId);
            out.put("supported", profilesSupported());
            out.put("accounts", list);
        } catch (JSONException ignored) {
        }
        return out.toString();
    }

    private void onAccountMessage(String data, JavaScriptReplyProxy reply) {
        JSONObject m;
        try {
            m = new JSONObject(data);
        } catch (JSONException | NullPointerException e) {
            return;
        }
        switch (m.optString("t")) {
            case "identity": {
                JSONObject a = findAccount(activeId);
                String name = m.optString("name").trim();
                String email = m.optString("email").trim();
                if (a != null && (!name.isEmpty() || !email.isEmpty())
                        && (!name.equals(a.optString("name")) || !email.equals(a.optString("email")))) {
                    try {
                        a.put("name", name);
                        a.put("email", email);
                        saveAccounts();
                    } catch (JSONException ignored) {
                    }
                }
                break;
            }
            case "switch":
                switchAccount(m.optString("id"));
                return;
            case "add":
                addAccount();
                return;
            case "remove":
                removeAccount(m.optString("id"));
                break;
            default:
                break;
        }
        reply.postMessage(accountsJson());
    }

    //A new WebView gets the other profile, so the activity starts over
    private void restartForAccount() {
        restart(true);
    }

    private void restartKeepingPage() {
        restart(false);
    }

    private void restart(boolean home) {
        if (home) forceHome = true;
        else saveLastChat();
        if (chatCookieManager != null) chatCookieManager.flush();
        setIntent(new Intent(Intent.ACTION_MAIN));  //do not replay a sign-in link in the other account
        focusPromptPending = false;
        recreate();
    }

    private void switchAccount(String id) {
        if (id.equals(activeId) || findAccount(id) == null) return;
        if (!profilesSupported()) {
            Toast.makeText(context, R.string.accounts_unsupported, Toast.LENGTH_LONG).show();
            return;
        }
        activeId = id;
        saveAccounts();
        restartForAccount();
    }

    private void addAccount() {
        if (!profilesSupported()) {
            Toast.makeText(context, R.string.accounts_unsupported, Toast.LENGTH_LONG).show();
            return;
        }
        android.content.SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        int n = sp.getInt("account_seq", 1);
        String profile = "acct_" + n;
        try {
            ProfileStore.getInstance().getOrCreateProfile(profile);
        } catch (RuntimeException e) {
            Log.w(TAG, "[addAccount] " + profile, e);
            Toast.makeText(context, R.string.account_failed, Toast.LENGTH_LONG).show();
            return;
        }
        sp.edit().putInt("account_seq", n + 1).apply();
        String id = "a" + n;
        accounts.put(newAccount(id, profile));
        activeId = id;
        saveAccounts();
        restartForAccount();
    }

    //Signs the account out of this device and deletes its data. The signed in account stays.
    private void removeAccount(String id) {
        JSONObject a = findAccount(id);
        if (a == null || id.equals(activeId)) return;
        String profile = a.optString("profile", DEFAULT_PROFILE);
        if (profilesSupported()) {
            try {
                ProfileStore store = ProfileStore.getInstance();
                Profile p = store.getProfile(profile);
                if (p != null) {
                    p.getCookieManager().removeAllCookies(null);
                    p.getCookieManager().flush();
                    p.getWebStorage().deleteAllData();
                }
                if (!DEFAULT_PROFILE.equals(profile)) store.deleteProfile(profile);
            } catch (RuntimeException e) {
                Log.w(TAG, "[removeAccount] " + profile, e);
            }
        }
        for (int i = 0; i < accounts.length(); i++) {
            JSONObject item = accounts.optJSONObject(i);
            if (item != null && item.optString("id").equals(id)) {
                accounts.remove(i);
                break;
            }
        }
        saveAccounts();
    }

}
