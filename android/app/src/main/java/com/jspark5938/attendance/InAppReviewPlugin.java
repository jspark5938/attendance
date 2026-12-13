package com.jspark5938.attendance;

import android.app.Activity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.review.ReviewInfo;
import com.google.android.play.core.review.ReviewManager;
import com.google.android.play.core.review.ReviewManagerFactory;

/**
 * Google Play In-App Review bridge.
 * JS: window.Capacitor.Plugins.InAppReview.requestReview()
 *
 * Resolves once the flow finishes. Play decides whether the dialog is actually shown
 * (quota) and never reports whether the user rated, so the result carries no review data.
 */
@CapacitorPlugin(name = "InAppReview")
public class InAppReviewPlugin extends Plugin {

    @PluginMethod
    public void requestReview(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("No activity");
            return;
        }
        ReviewManager manager = ReviewManagerFactory.create(activity);
        manager.requestReviewFlow().addOnCompleteListener(request -> {
            if (!request.isSuccessful()) {
                Exception e = request.getException();
                call.reject("requestReviewFlow failed", e);
                return;
            }
            ReviewInfo reviewInfo = request.getResult();
            activity.runOnUiThread(() ->
                manager.launchReviewFlow(activity, reviewInfo).addOnCompleteListener(flow -> call.resolve())
            );
        });
    }
}
