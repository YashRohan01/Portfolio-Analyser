import { Capacitor, registerPlugin } from "@capacitor/core";

/** Kosh as an Android app. The same screens also run as a website, where nothing here is used. */
export const isApp = Capacitor.isNativePlatform();

export type AppSession = { access_token: string; refresh_token: string };

/** The part written in Kotlin: android/app/src/main/java/app/kosh/wealth/KoshPlugin.kt */
type Phone = {
  /** The address of the backend. Only a version for testing can change it. */
  server(): Promise<{ address: string; can_change: boolean }>;
  /** Fails when Kosh doesn't answer there. Otherwise the login is gone, because it belongs to the old server. */
  moveServer(to: { address: string }): Promise<void>;
  /** Keeps the login in the phone's encrypted storage, where the widgets find it too. */
  keepSession(session: AppSession): Promise<void>;
  /** A new access token. Null means nobody is signed in. Fails while the server can't be reached. */
  renew(): Promise<{ access_token: string | null }>;
  /** Forgets the login on this phone, and ends the session on the server if it can be reached. */
  endSession(): Promise<void>;
  /** Android's own list of Google accounts. `id_token` is null when the user closes it. */
  chooseGoogleAccount(ask: { client_id: string; nonce: string }): Promise<{ id_token: string | null }>;
  /** Asks where to save a file. `saved` is false when the user changes their mind. */
  saveFile(file: { name: string; type: string; base64: string }): Promise<{ saved: boolean }>;
  /** Which version of the app this is. One from the Play Store never has an update here. */
  version(): Promise<{ name: string; has_update: boolean }>;
  /** Gets the newer version. Android asks once whether Kosh may install it, and closes Kosh for a moment when it does. */
  installUpdate(): Promise<void>;
  /** Something was saved, so the widgets get new figures. */
  refreshWidgets(): Promise<void>;
  /** Closes what a widget opened. `message` is shown for a moment over the home screen. */
  closeSheet(end: { message?: string; open_app?: boolean }): Promise<void>;
  /** The widget being set up. `accounts` are those of the last figures. */
  widget(): Promise<{ setup: WidgetSetup | null; accounts: { id: string; name: string }[] }>;
  saveWidget(setup: WidgetSetup): Promise<void>;
};

/** What one "My view" widget shows. */
export type WidgetSetup = {
  figures: Figure[];
  /** The accounts whose balances are added up. Empty means all of them. */
  account_ids: string[];
  button: WidgetButton;
  /** Amounts stay hidden until they are tapped. */
  hides_amounts: boolean;
};
export type Figure = "TODAY" | "MONTH" | "BALANCES" | "WEALTH" | "PORTFOLIO" | "NEXT_PAYMENT" | "NEXT_SIP";
export type WidgetButton = "SPEAK" | "TYPE" | "NONE";

export const phone = registerPlugin<Phone>("Kosh");
