package in.dattamandir.donations;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Lets the user pick one or MANY backup files with Android's own file picker and returns
 * each file's name and text. More reliable than the WebView's built-in file input.
 */
@CapacitorPlugin(name = "BackupPicker")
public class BackupPickerPlugin extends Plugin {

    private static final int MAX_BYTES = 15 * 1024 * 1024;

    @PluginMethod
    public void pick(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startActivityForResult(call, intent, "onPicked");
    }

    @ActivityCallback
    private void onPicked(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        JSObject ret = new JSObject();
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null) {
            ret.put("files", new JSArray());
            call.resolve(ret);
            return;
        }
        ret.put("files", readUris(urisFrom(data)));
        call.resolve(ret);
    }

    /* ---------- files shared INTO the app (Files app -> Share -> this app) ---------- */

    private final List<Uri> pending = new ArrayList<>();

    @Override
    public void load() {
        if (getActivity() != null) {
            collect(getActivity().getIntent());
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        collect(intent);
        notifyListeners("incomingFiles", new JSObject());
    }

    private void collect(Intent intent) {
        if (intent == null) {
            return;
        }
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            return;
        }
        List<Uri> uris = urisFrom(intent);
        if (uris.isEmpty()) {
            Uri one = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (one != null) {
                uris.add(one);
            }
        }
        synchronized (pending) {
            pending.addAll(uris);
        }
        // consume so a rotation / resume does not import the same files again
        intent.setAction(Intent.ACTION_MAIN);
        intent.removeExtra(Intent.EXTRA_STREAM);
        intent.setClipData(null);
    }

    @PluginMethod
    public void takeIncoming(PluginCall call) {
        List<Uri> uris;
        synchronized (pending) {
            uris = new ArrayList<>(pending);
            pending.clear();
        }
        JSObject ret = new JSObject();
        ret.put("files", readUris(uris));
        call.resolve(ret);
    }

    private List<Uri> urisFrom(Intent data) {
        List<Uri> uris = new ArrayList<>();
        ClipData clip = data.getClipData();
        if (clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null) {
                    uris.add(u);
                }
            }
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        return uris;
    }

    private JSArray readUris(List<Uri> uris) {
        JSArray files = new JSArray();
        ContentResolver resolver = getContext().getContentResolver();
        for (Uri uri : uris) {
            JSObject f = new JSObject();
            f.put("name", displayName(resolver, uri));
            try (InputStream in = resolver.openInputStream(uri)) {
                if (in == null) {
                    f.put("error", "cannot open file");
                } else {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buf = new byte[16384];
                    int n;
                    boolean tooBig = false;
                    while ((n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                        if (out.size() > MAX_BYTES) {
                            tooBig = true;
                            break;
                        }
                    }
                    if (tooBig) {
                        f.put("error", "file too large");
                    } else {
                        f.put("text", new String(out.toByteArray(), StandardCharsets.UTF_8));
                    }
                }
            } catch (Exception e) {
                f.put("error", String.valueOf(e.getMessage()));
            }
            files.put(f);
        }
        return files;
    }

    private String displayName(ContentResolver resolver, Uri uri) {
        String name = null;
        try (Cursor c = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                name = c.getString(0);
            }
        } catch (Exception e) {
            // ignore, fall back to the last path segment
        }
        if (name == null) {
            String p = uri.getLastPathSegment();
            name = (p == null) ? "file" : p;
        }
        return name;
    }
}
