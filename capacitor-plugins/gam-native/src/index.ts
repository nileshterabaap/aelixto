import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface GamNativePlugin {
  updateChatInput(options: { editorId: string; x: number; y: number; width: number; height: number; value: string }): Promise<void>;
  hideChatInput(options: { editorId: string }): Promise<void>;
  addListener(eventName: 'chatInput', listener: (event: { editorId: string; kind: 'text' | 'image' | 'send' | 'focus' | 'error'; value?: string; base64?: string; mimeType?: string }) => void): Promise<PluginListenerHandle>;
  /** Android Play Store attribution; empty for installs without a referrer. */
  getInstallReferrer(): Promise<{ referrer: string }>;
  /** iOS: reads only an Aelixto invitation, after explicit user permission. */
  /** Initialize the Google Mobile Ads SDK. Safe to call multiple times. */
  initialize(options?: { testDeviceIds?: string[] }): Promise<{ status: string }>;

  /** UMP consent status (Google-certified CMP via Funding Choices). */
  requestConsentInfo(): Promise<{
    status: 'REQUIRED' | 'NOT_REQUIRED' | 'OBTAINED' | 'UNKNOWN';
    isConsentFormAvailable: boolean;
    /**
     * True only when the UMP privacy message applies to this user's region
     * (GDPR/CPRA etc). Used to decide whether the Settings row that reopens
     * the privacy options form should be shown at all.
     */
    privacyOptionsRequired?: boolean;
  }>;
  /** Load and show the consent form if required. Resolves after user chooses. */
  showConsentFormIfRequired(): Promise<{ shown: boolean }>;
  /** Always show the "Manage ad preferences" form (for Settings row). */
  showPrivacyOptionsForm(): Promise<void>;

  /** iOS App Tracking Transparency (no-op on Android). */
  requestTrackingAuthorization(): Promise<{
    status: 'authorized' | 'denied' | 'restricted' | 'notDetermined' | 'unavailable';
  }>;

  /**
   * Load a single Google Ad Manager native ad (`/NETWORK_CODE/unit`).
   * Returns a creative descriptor; a synthetic `adId` handle is included so
   * the plugin can attach impression/click reporting later.
   */
  loadNativeAd(options: { adUnitId: string }): Promise<NativeAdCreative | null>;

  /**
   * Mount a real native `NativeAdView` (Android) / `GADNativeAdView` (iOS)
   * as an overlay above the webview at the given CSS-pixel rect. This is
   * the only rendering path that lets Google's SDK auto-track impressions
   * and billable clicks on both platforms.
   */
  presentNativeAd(options: {
    adId: string;
    x: number; y: number; width: number; height: number;
    /** CSS px of chrome at the top/bottom the overlay must be clipped by. */
    clipTop?: number; clipBottom?: number;
    /** Fade the complete card in once, without affecting later scroll updates. */
    fadeInDurationMs?: number;
  }): Promise<void>;
  /** Reposition the overlay after scroll/resize. */
  updateNativeAdFrame(options: {
    adId: string;
    x: number; y: number; width: number; height: number;
    clipTop?: number; clipBottom?: number;
  }): Promise<void>;
  /** Free the underlying native ad object when the card unmounts. */
  destroyAd(options: { adId: string }): Promise<void>;

  /**
   * Remove delivered push notifications stamped with the given dismiss key
   * (Android: FCM notification tag; iOS: APNs payload `dismissKey`). Used so
   * a post's or chat's alert leaves the phone's notification shade once the
   * user opens the matching content. No-op on web.
   */
  dismissNotifications(options: { key: string }): Promise<{ dismissed: number }>;
}

export interface NativeAdCreative {
  adId: string;
  headline?: string;
  body?: string;
  advertiser?: string;
  callToAction?: string;
  iconUrl?: string;
  imageUrl?: string;
  /** width / height of the main media (poster or video). */
  mediaAspectRatio?: number;
  starRating?: number;
  price?: string;
  store?: string;
  responseInfo?: string;
}

export const GamNative = registerPlugin<GamNativePlugin>('GamNative');