# Datta Mandir Daan – offline donation book (Android)

Marathi / Kannada / English donation bookkeeping for **Datta Mandir, Ugar Khurd**.
Built with **Capacitor** (web UI wrapped in a native Android app). All data stays on the phone; no internet is needed.

## Build the APK

You need: **Node.js 20+** and **Android Studio** (it brings the Android SDK and a JDK).

```bash
cd datta-mandir-app
npm install                 # downloads Capacitor + the Noto fonts (needs internet once)
npm run fonts               # copies the fonts into www/fonts so the app works offline
npx cap add android         # creates the android/ project (first time only)
npx cap sync android        # copies www/ into the Android project
npx cap open android        # opens Android Studio
```

In Android Studio: wait for Gradle sync, then **Build ▸ Build Bundle(s) / APK(s) ▸ Build APK(s)**.
The file is `android/app/build/outputs/apk/debug/app-debug.apk`.

Command-line alternative (needs JAVA_HOME set to the JDK Capacitor asks for; `npx cap doctor` shows requirements):

```bash
npm run apk                 # = fonts + sync + gradlew assembleDebug
```

Install: copy the APK to the phone and open it (allow "install unknown apps"), or `adb install -r app-debug.apk`.

For a signed release APK / Play Store bundle: Android Studio ▸ **Build ▸ Generate Signed Bundle / APK**.

After you change anything in `www/`, run `npx cap sync android` and rebuild.

## App icon (optional)

```bash
npm i -D @capacitor/assets
# put a 1024x1024 icon at assets/icon-only.png, then:
npx capacitor-assets generate --android
```

## Using the app

* **Language**: EN / मराठी / ಕನ್ನಡ buttons at the top. Names and the "other" type can be typed in any language –
  add the Marathi and Kannada keyboards in Gboard (Settings ▸ System ▸ Languages ▸ On-screen keyboard).
* **Receipts**: tap an entry (or save a new one) ▸ *Download receipt (PDF)* or *Share as image*.
  Labels are printed in Marathi + Kannada + English; the donor name appears as typed; the amount is in English numerals and English words.
* **Excel**: *Data* tab ▸ single day or date range. The *History* tab can also export whatever filter is currently applied.
* **Move data to another phone**: *Data* tab ▸ *Export backup file* ▸ send the file ▸ on the other phone *Import from backup file*
  (Merge = add new entries; Replace = overwrite). Give each phone its own receipt prefix (e.g. A / B) in *Temple details* so numbers never clash.
  Deleted entries are not removed by *Merge*; use *Replace* for an exact copy.
* **Back up regularly**: data lives only in the app's storage – uninstalling the app or clearing its data erases it.

## Files

```
www/index.html          screen shell
www/css/style.css       beige / orange-brown theme
www/js/i18n.js          Marathi, Kannada, English texts (UI + receipt)
www/js/core.js          storage, filters, analytics, XLSX + PDF writers
www/js/receipt.js       trilingual receipt drawing
www/js/app.js           screens and actions
scripts/copy-fonts.mjs  offline font setup
scripts/test-core.mjs   logic tests (npm test)
```

Temple names (all three languages) can be edited in the app under *Data ▸ Temple details & receipts*.
