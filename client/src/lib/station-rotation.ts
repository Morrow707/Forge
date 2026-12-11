/* THE WEIGHT ROOM STATION IS THE ONE SCREEN ON AN IPHONE THAT TURNS (Scott, 2026-12-10).
 *
 * Every other iPhone screen is held upright by the app (AppDelegate). While the station is
 * mounted this tells the app to let the phone turn, and puts it back when the station closes.
 * An iPad turns on every screen already, and a browser cannot be locked, so both are no-ops. */
import { Capacitor, registerPlugin } from "@capacitor/core";

type StationRotationApi = { setStationOpen(options: { open: boolean }): Promise<{ open: boolean }> };
// The method lives on the AppIcon plugin: see AppIconPlugin.swift for why.
const AppIcon = registerPlugin<StationRotationApi>("AppIcon");

export async function setStationRotation(open: boolean): Promise<void> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "ios") return;
  try {
    await AppIcon.setStationOpen({ open });
  } catch {
    // An older build without the method: the station still works upright.
  }
}
