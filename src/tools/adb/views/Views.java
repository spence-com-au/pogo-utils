import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

/**
 * Prints the views of the window in front as `uiautomator dump` does, an XML node for each carrying its text, class,
 * package and bounds, which is what Send to phone reads the game's input bar by. In a quarter of a second where the
 * dump takes two on a Pixel 8 Pro: `uiautomator` takes a second to start where this small dex takes a quarter, and
 * then waits for the window to go idle, where this reads it as it stands. Run as the shell user, by `app_process` with
 * this class's dex on its classpath, since an app may not connect a `UiAutomation`.
 *
 * Given an argument, UTF-8 in base64, it puts that text in the text box that has focus instead, in place of whatever
 * the box holds, and prints nothing. The text goes to the box itself rather than through a keyboard, so it may hold any
 * character, where `input text` fails for one the phone's virtual keyboard has no key for.
 *
 * Reflection throughout, as `ScreenPower` is written, so that it builds against a plain JDK rather than Android's own
 * classes, which leave out the hidden constructor and `connect` it calls.
 */
public final class Views {
    /** `AccessibilityNodeInfo`'s constants, whose values are part of Android's public API. */
    private static final int FOCUS_INPUT = 1;
    private static final int ACTION_SET_TEXT = 0x00200000;
    private static final String TEXT_ARGUMENT = "ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE";

    public static void main(String[] args) {
        int status = 0;

        try {
            run(args);
        } catch (Throwable e) {
            // Uncaught, it would end the process with nothing said but `Killed`, the reason going to logcat alone.
            System.err.println(e instanceof InvocationTargetException ? e.getCause() : e);
            status = 1;
        }

        // The connection's handler thread is no daemon, so the process would otherwise wait on it for good.
        System.exit(status);
    }

    private static void run(String[] args) throws Exception {
        // `UiAutomation` makes a handler on the main thread's looper, which `app_process` leaves unmade.
        Class<?> looper = Class.forName("android.os.Looper");
        looper.getMethod("prepareMainLooper").invoke(null);

        Class<?> handlerThread = Class.forName("android.os.HandlerThread");
        Thread thread = (Thread) handlerThread.getConstructor(String.class).newInstance("Views");
        thread.start();

        Class<?> automationClass = Class.forName("android.app.UiAutomation");
        Object automation = automationClass
                .getConstructor(looper, Class.forName("android.app.IUiAutomationConnection"))
                .newInstance(handlerThread.getMethod("getLooper").invoke(thread),
                        Class.forName("android.app.UiAutomationConnection").getConstructor().newInstance());

        automationClass.getMethod("connect").invoke(automation);

        try {
            Object root = root(automation, automationClass.getMethod("getRootInActiveWindow"));

            if (args.length > 0) {
                write(root, new String(Base64.getDecoder().decode(args[0]), StandardCharsets.UTF_8));
            } else {
                System.out.println(dump(root));
            }
        } finally {
            automationClass.getMethod("disconnect").invoke(automation);
        }
    }

    /** The window in front's root view, asked for again for up to a second, since there is none while one opens. */
    private static Object root(Object automation, Method getRoot) throws Exception {
        for (int attempt = 0; attempt < 20; attempt++) {
            Object root = getRoot.invoke(automation);

            if (root != null) {
                return root;
            }

            Thread.sleep(50);
        }

        throw new IllegalStateException("no window in front");
    }

    /** Puts `text` in the text box under `root` that has focus, in place of what it holds. */
    private static void write(Object root, String text) throws Exception {
        Class<?> viewClass = root.getClass();
        Object box = viewClass.getMethod("findFocus", int.class).invoke(root, FOCUS_INPUT);

        if (box == null) {
            throw new IllegalStateException("no text box has focus");
        }

        Class<?> bundleClass = Class.forName("android.os.Bundle");
        Object arguments = bundleClass.getConstructor().newInstance();
        bundleClass.getMethod("putCharSequence", String.class, CharSequence.class)
                .invoke(arguments, TEXT_ARGUMENT, text);

        Method act = viewClass.getMethod("performAction", int.class, bundleClass);

        if (!(Boolean) act.invoke(box, ACTION_SET_TEXT, arguments)) {
            throw new IllegalStateException("the text box took no text");
        }
    }

    private static String dump(Object root) throws Exception {
        StringBuilder out = new StringBuilder("<hierarchy>");

        node(root, out, Class.forName("android.graphics.Rect"));

        return out.append("</hierarchy>").toString();
    }

    /** Writes `view` and every view under it to `out`. */
    private static void node(Object view, StringBuilder out, Class<?> rectClass) throws Exception {
        Class<?> viewClass = view.getClass();
        Object rect = rectClass.getConstructor().newInstance();

        viewClass.getMethod("getBoundsInScreen", rectClass).invoke(view, rect);

        out.append("<node text=\"").append(escaped(viewClass.getMethod("getText").invoke(view)))
                .append("\" class=\"").append(escaped(viewClass.getMethod("getClassName").invoke(view)))
                .append("\" package=\"").append(escaped(viewClass.getMethod("getPackageName").invoke(view)))
                .append("\" bounds=\"[").append(rectClass.getField("left").getInt(rect))
                .append(',').append(rectClass.getField("top").getInt(rect))
                .append("][").append(rectClass.getField("right").getInt(rect))
                .append(',').append(rectClass.getField("bottom").getInt(rect))
                .append("]\">");

        int children = (Integer) viewClass.getMethod("getChildCount").invoke(view);
        Method child = viewClass.getMethod("getChild", int.class);

        for (int i = 0; i < children; i++) {
            Object next = child.invoke(view, i);

            if (next != null) {
                node(next, out, rectClass);
            }
        }

        out.append("</node>");
    }

    /** `text` as an XML attribute's value holds it, or nothing where there is none. */
    private static String escaped(Object text) {
        if (text == null) {
            return "";
        }

        return text.toString().replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
                .replace("\"", "&quot;").replace("'", "&apos;");
    }
}
