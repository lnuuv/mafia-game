# The app has no reflection-based APIs: the WebView bridge uses
# WebViewCompat.addWebMessageListener (no @JavascriptInterface), and ZXing
# and CameraX ship their own consumer rules where needed.

# Keep line numbers for readable crash stack traces.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
