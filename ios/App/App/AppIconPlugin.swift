import Foundation
import UIKit
import Capacitor

// A PROGRAM'S APP ICON COLOR (Scott, 2026-11-19, "pure personalization"). Apple lets an app
// switch only among icons built into it, so the colors are the AppIcon-<id> sets in
// Assets.xcassets (shared/brand-extras.ts BRAND_APP_ICONS names the same ids) and this switches
// between them. iOS shows its own "You have changed the icon" alert each time; the web layer only
// asks when the program's choice differs from the icon in use, so it appears once per change.
@objc(AppIconPlugin)
public class AppIconPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppIconPlugin"
    public let jsName = "AppIcon"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getIcon", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setIcon", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setStationOpen", returnType: CAPPluginReturnPromise)
    ]

    // THE WEIGHT ROOM STATION'S ROTATION (2026-12-10). It lives on this plugin, and not in a file
    // of its own, because a new Swift file has to be added to the Xcode project by hand and this
    // one is already in it. `open` true lets an iPhone turn sideways while the station is on
    // screen; false puts every other screen back upright (AppDelegate reads the flag).
    @objc func setStationOpen(_ call: CAPPluginCall) {
        let open = call.getBool("open") ?? false
        DispatchQueue.main.async {
            AppDelegate.weightRoomStationOpen = open
            // The same two steps the sprint camera takes (AvBodyTrackingPlugin): tell UIKit to
            // ask the app delegate again, and, when closing on an iPhone, turn it back upright.
            // Both need iOS 16; on 15 the answer still changes at the next turn of the device.
            if #available(iOS 16.0, *),
               let scene = UIApplication.shared.connectedScenes
                   .compactMap({ $0 as? UIWindowScene })
                   .first(where: { $0.activationState == .foregroundActive })
                   ?? UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first {
                scene.windows.first?.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
                if !open && UIDevice.current.userInterfaceIdiom != .pad {
                    scene.requestGeometryUpdate(.iOS(interfaceOrientations: .portrait)) { _ in }
                }
            }
            call.resolve(["open": open])
        }
    }

    @objc func getIcon(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            call.resolve([
                "supported": UIApplication.shared.supportsAlternateIcons,
                "name": UIApplication.shared.alternateIconName ?? NSNull()
            ])
        }
    }

    // `name` is the asset set's name ("AppIcon-navy"), or null/absent for Forge's own icon.
    @objc func setIcon(_ call: CAPPluginCall) {
        let name = call.getString("name")
        DispatchQueue.main.async {
            guard UIApplication.shared.supportsAlternateIcons else {
                call.reject("This device doesn't support changing the app icon.")
                return
            }
            if UIApplication.shared.alternateIconName == name {
                call.resolve(["name": name ?? NSNull()])
                return
            }
            UIApplication.shared.setAlternateIconName(name) { error in
                if let error = error as NSError? {
                    call.reject("Couldn't change the app icon: \(error.domain) \(error.code)")
                } else {
                    call.resolve(["name": name ?? NSNull()])
                }
            }
        }
    }
}
