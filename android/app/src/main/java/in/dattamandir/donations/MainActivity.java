package in.dattamandir.donations;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WhatsAppSharePlugin.class);
        registerPlugin(BackupPickerPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
