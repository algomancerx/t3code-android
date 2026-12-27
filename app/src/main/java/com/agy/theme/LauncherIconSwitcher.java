package com.agy.theme;

import android.content.Context;

/**
 * Kept as a safe no-op. Dynamically disabling LauncherDarkActivity /
 * LauncherLightActivity via PackageManager.setComponentEnabledSetting() while
 * one of them is the task's root Activity causes Android (observed on
 * Android 15 / OxygenOS) to kill the task and drop the app from Recents
 * whenever the app is minimized, while CoreServerService stays running.
 *
 * MainActivity now serves as the single permanent LAUNCHER entry point.
 */
public final class LauncherIconSwitcher {

    private LauncherIconSwitcher() {
    }

    public static void scheduleSwitch(boolean dark) {
    }

    public static void apply(Context context, boolean dark) {
    }

    public static void onAppBackgrounded(Context context) {
    }
}
