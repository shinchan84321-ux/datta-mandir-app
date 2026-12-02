package in.dattamandir.donations;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

/**
 * Opens WhatsApp (or WhatsApp Business) straight into the chat with a given number,
 * with a file attached and ready to send. The user still taps Send inside WhatsApp.
 * Only files inside this app's own cache folder can be shared.
 */
@CapacitorPlugin(name = "WhatsAppShare")
public class WhatsAppSharePlugin extends Plugin {

    private static final String[] PACKAGES = { "com.whatsapp.w4b", "com.whatsapp"};

    @PluginMethod
    public void send(PluginCall call) {
        String path = call.getString("path");
        String phone = call.getString("phone");
        String text = call.getString("text", "");
        String mime = call.getString("mime", "application/pdf");

        if (path == null || phone == null) {
            call.reject("path and phone are required");
            return;
        }
        String digits = phone.replaceAll("[^0-9]", "");
        if (digits.length() < 8) {
            call.reject("Invalid phone number");
            return;
        }

        try {
            String filePath = Uri.parse(path).getPath();
            if (filePath == null) {
                call.reject("Invalid file path");
                return;
            }
            File file = new File(filePath).getCanonicalFile();
            File cacheDir = getContext().getCacheDir().getCanonicalFile();
            if (!file.isFile() || !file.getPath().startsWith(cacheDir.getPath() + File.separator)) {
                call.reject("File is not allowed");
                return;
            }

            Uri uri = FileProvider.getUriForFile(
                getContext(), getContext().getPackageName() + ".fileprovider", file);

            for (String pkg : PACKAGES) {
                Intent intent = new Intent(Intent.ACTION_SEND);
                intent.setType(mime);
                intent.putExtra(Intent.EXTRA_STREAM, uri);
                if (!text.isEmpty()) {
                    intent.putExtra(Intent.EXTRA_TEXT, text);
                }
                intent.putExtra("jid", digits + "@s.whatsapp.net");
                intent.setPackage(pkg);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    getActivity().startActivity(intent);
                    JSObject result = new JSObject();
                    result.put("package", pkg);
                    call.resolve(result);
                    return;
                } catch (ActivityNotFoundException e) {
                    // try the next WhatsApp variant
                }
            }
            call.reject("WhatsApp is not installed");
        } catch (Exception e) {
            call.reject("Could not open WhatsApp: " + e.getMessage());
        }
    }
}
