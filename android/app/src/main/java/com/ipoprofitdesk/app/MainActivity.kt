package com.ipoprofitdesk.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.ProgressBar
import android.widget.Toast

/**
 * Lightweight WebView shell for the deployed IPO Profit Desk PWA.
 *
 * The app deliberately contains no copy of the frontend. It loads one HTTPS
 * URL from BuildConfig.WEB_APP_URL (set by `webAppUrl` in gradle.properties),
 * keeps web navigation inside the app, opens third-party links in the browser,
 * and shows a local offline page when the server cannot be reached.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private lateinit var progress: ProgressBar
    private var lastBackPress = 0L
    private var showingOffline = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        // Leave the splash theme right before the content view is created.
        setTheme(R.style.Theme_IPOProfitDesk)
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webView)
        progress = findViewById(R.id.progress)

        webView.setBackgroundColor(0xFF0B1220.toInt())
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            loadsImagesAutomatically = true
            mediaPlaybackRequiresUserGesture = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_DEFAULT
            allowFileAccess = false
            allowContentAccess = false
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
            userAgentString = "$userAgentString IPOProfitDeskAndroid/1.0"
        }

        webView.addJavascriptInterface(Bridge(), "AndroidBridge")
        webView.webViewClient = IpdWebViewClient()
        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (newProgress >= 100) {
                    progress.visibility = View.GONE
                } else {
                    progress.visibility = View.VISIBLE
                    progress.progress = newProgress
                }
            }
        }

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            loadSite()
        }
    }

    private fun loadSite() {
        showingOffline = false
        progress.visibility = View.VISIBLE
        webView.loadUrl(BuildConfig.WEB_APP_URL)
    }

    private fun showOffline() {
        if (showingOffline) return
        showingOffline = true
        progress.visibility = View.GONE
        webView.loadUrl("file:///android_asset/offline.html")
    }

    private fun isSameSite(uri: Uri): Boolean {
        val site = Uri.parse(BuildConfig.WEB_APP_URL)
        return uri.host != null && uri.host.equals(site.host, ignoreCase = true)
    }

    private fun openExternally(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: Exception) {
            Toast.makeText(this, R.string.no_app_for_link, Toast.LENGTH_SHORT).show()
        }
    }

    private inner class IpdWebViewClient : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            val scheme = uri.scheme?.lowercase()
            if (scheme == "http" || scheme == "https") {
                if (isSameSite(uri)) return false
                openExternally(uri)
                return true
            }
            // mailto:, tel:, intent: and similar leave the app.
            if (scheme == "mailto" || scheme == "tel" || scheme == "sms" || scheme == "intent") {
                openExternally(uri)
                return true
            }
            return false
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            super.onPageStarted(view, url, favicon)
            if (url?.startsWith("file:///android_asset/offline.html") == true) return
            progress.visibility = View.VISIBLE
        }

        override fun onPageFinished(view: WebView, url: String?) {
            super.onPageFinished(view, url)
            if (url?.startsWith("file:///android_asset/offline.html") == true) return
            progress.visibility = View.GONE
        }

        override fun onReceivedError(
            view: WebView,
            request: WebResourceRequest,
            error: WebResourceError
        ) {
            if (request.isForMainFrame) showOffline()
        }

        override fun onReceivedHttpError(
            view: WebView,
            request: WebResourceRequest,
            errorResponse: WebResourceResponse
        ) {
            // A 5xx on the document itself is effectively an outage; show the
            // offline page instead of a raw server error. API calls are left to
            // the app's own error handling.
            if (request.isForMainFrame && errorResponse.statusCode >= 500) showOffline()
        }
    }

    private inner class Bridge {
        @JavascriptInterface
        fun retry() {
            runOnUiThread { loadSite() }
        }

        @JavascriptInterface
        fun openUrl(url: String) {
            val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return
            runOnUiThread {
                if (isSameSite(uri)) webView.loadUrl(url) else openExternally(uri)
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }

    @Deprecated("Deprecated in API 33; kept for the manifest's legacy back handling")
    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
            return
        }
        val now = System.currentTimeMillis()
        if (now - lastBackPress < 2000) {
            super.onBackPressed()
        } else {
            lastBackPress = now
            Toast.makeText(this, R.string.press_back_again, Toast.LENGTH_SHORT).show()
        }
    }
}
