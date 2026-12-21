import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        return true
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Share Extension may have dropped a link into the App Group.
        NotificationCenter.default.post(name: Notification.Name("triggerSendIntent"), object: nil)
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        if url.scheme == "aelixto" && url.host == "share" {
            NotificationCenter.default.post(name: Notification.Name("triggerSendIntent"), object: nil)
            return true
        }
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

    // Required by @capacitor/push-notifications to receive the APNs token.
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }
}

// iOS 27 refuses to launch apps built with its SDK unless they adopt the scene
// life cycle (crash: UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption).
// Kept in this file so no Xcode target membership has to be edited.
// Registered in Info.plist under UIApplicationSceneManifest; the Main storyboard
// still creates the window and the Capacitor bridge view controller.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        // Plugins (splash screen, sign-in) still look up the window on the app delegate.
        (UIApplication.shared.delegate as? AppDelegate)?.window = window

        // Links that started the app arrive here instead of the app delegate.
        // Deliver them after the bridge and its plugins have loaded.
        let urlContexts = connectionOptions.urlContexts
        let activities = connectionOptions.userActivities
        guard !urlContexts.isEmpty || !activities.isEmpty else { return }
        DispatchQueue.main.async {
            self.open(urlContexts)
            activities.forEach { self.resume($0) }
        }
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        // Share Extension may have dropped a link into the App Group.
        NotificationCenter.default.post(name: Notification.Name("triggerSendIntent"), object: nil)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        open(URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        resume(userActivity)
    }

    private func open(_ contexts: Set<UIOpenURLContext>) {
        guard let appDelegate = UIApplication.shared.delegate as? AppDelegate else { return }
        for context in contexts {
            var options: [UIApplication.OpenURLOptionsKey: Any] = [
                .openInPlace: context.options.openInPlace
            ]
            if let source = context.options.sourceApplication {
                options[.sourceApplication] = source
            }
            if let annotation = context.options.annotation {
                options[.annotation] = annotation
            }
            _ = appDelegate.application(UIApplication.shared, open: context.url, options: options)
        }
    }

    private func resume(_ userActivity: NSUserActivity) {
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
    }
}
