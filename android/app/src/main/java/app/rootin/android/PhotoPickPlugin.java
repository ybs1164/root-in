package app.rootin.android;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * 사진 추가: photos from the album with when and where they were taken still
 * in them. The WebView's file input goes to the system photo picker, which
 * blanks the location whatever the app is allowed; the documents picker hands
 * over the original once ACCESS_MEDIA_LOCATION is granted. Without it photos
 * can still be picked, only their place has to be set by hand.
 */
@CapacitorPlugin(
    name = "PhotoPick",
    permissions = { @Permission(alias = "mediaLocation", strings = { Manifest.permission.ACCESS_MEDIA_LOCATION }) }
)
public class PhotoPickPlugin extends Plugin {

    @PluginMethod
    public void pick(PluginCall call) {
        // Before Android 10 nothing is taken out, and there's no such permission.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && getPermissionState("mediaLocation") != PermissionState.GRANTED) {
            requestPermissionForAlias("mediaLocation", call, "permissionAnswered");
            return;
        }
        openPicker(call);
    }

    /** Allowed or not, the picker opens. */
    @PermissionCallback
    private void permissionAnswered(PluginCall call) {
        openPicker(call);
    }

    private void openPicker(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("image/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try {
            startActivityForResult(call, intent, "photosPicked");
        } catch (Exception error) {
            call.reject("사진 선택 화면을 열 수 없어요.", error);
        }
    }

    @ActivityCallback
    private void photosPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSArray photos = new JSArray();
        Intent data = result.getData();
        if (result.getResultCode() == Activity.RESULT_OK && data != null) {
            ClipData many = data.getClipData();
            if (many != null) {
                for (int i = 0; i < many.getItemCount(); i++) {
                    Uri uri = many.getItemAt(i).getUri();
                    if (uri != null) photos.put(uri.toString());
                }
            } else if (data.getData() != null) {
                photos.put(data.getData().toString());
            }
        }
        JSObject answer = new JSObject();
        answer.put("photos", photos);
        call.resolve(answer);
    }

    /** One photo copied where the WebView can read it; `done` with its files takes them away again. */
    @PluginMethod
    public void read(PluginCall call) {
        String from = call.getString("uri");
        if (from == null || !from.startsWith("content://")) {
            call.reject("사진을 읽을 수 없어요.");
            return;
        }
        // Not the main thread: a photo is several megabytes.
        new Thread(() -> {
            File original = null;
            try {
                Uri uri = Uri.parse(from);
                ContentResolver resolver = getContext().getContentResolver();
                original = File.createTempFile("photo", null, folder());
                try (InputStream in = openOriginal(resolver, uri); OutputStream out = new FileOutputStream(original)) {
                    byte[] buffer = new byte[64 * 1024];
                    for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
                }
                JSObject answer = new JSObject();
                answer.put("path", original.getAbsolutePath());
                String type = resolver.getType(uri);
                if (type != null && (type.contains("heic") || type.contains("heif"))) {
                    File shown = asJpeg(original);
                    if (shown != null) answer.put("shown", shown.getAbsolutePath());
                }
                call.resolve(answer);
            } catch (Exception | OutOfMemoryError error) {
                if (original != null) original.delete();
                call.reject("사진을 읽을 수 없어요.");
            }
        }).start();
    }

    /** The files of a photo that has been read. */
    @PluginMethod
    public void done(PluginCall call) {
        String root = folder().getAbsolutePath() + File.separator;
        for (String key : new String[] { "path", "shown" }) {
            String path = call.getString(key);
            if (path != null && path.startsWith(root) && !path.contains("..")) new File(path).delete();
        }
        call.resolve();
    }

    private File folder() {
        File folder = new File(getContext().getCacheDir(), "photo-pick");
        folder.mkdirs();
        return folder;
    }

    /** The untouched file where the album lets it be asked for, else the document as it's given. */
    private InputStream openOriginal(ContentResolver resolver, Uri uri) throws IOException {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                Uri media = MediaStore.getMediaUri(getContext(), uri);
                InputStream in = media == null ? null : resolver.openInputStream(MediaStore.setRequireOriginal(media));
                if (in != null) return in;
            } catch (Exception notAllowed) {
                // Not from the album, or not allowed: the document itself.
            }
        }
        InputStream in = resolver.openInputStream(uri);
        if (in == null) throw new IOException("no stream");
        return in;
    }

    /** The WebView can't draw HEIC: a JPEG of it, upright, no bigger than it needs to be. */
    private File asJpeg(File original) throws IOException {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return null;
        Bitmap bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(original), (decoder, info, source) -> {
            decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            int shorter = Math.min(info.getSize().getWidth(), info.getSize().getHeight());
            decoder.setTargetSampleSize(Math.max(1, shorter / 1600));
        });
        File shown = File.createTempFile("shown", ".jpg", folder());
        try (OutputStream out = new FileOutputStream(shown)) {
            bitmap.compress(Bitmap.CompressFormat.JPEG, 92, out);
        } finally {
            bitmap.recycle();
        }
        return shown;
    }
}
