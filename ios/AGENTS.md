# iOS app

- The iPhone app uses the UIKit scene life cycle (`SceneDelegate` inside `AppDelegate.swift`, registered in `Info.plist`), forwarding links to the app delegate/Capacitor proxy, because apps built with the iOS 27 SDK crash at launch without it.
