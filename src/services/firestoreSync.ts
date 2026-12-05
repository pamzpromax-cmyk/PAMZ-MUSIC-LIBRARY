import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase.ts';
import type { UserAccount, UserProfile, UserSettings } from '../types.ts';

let syncChain: Promise<void> = Promise.resolve();

function clampNonEmpty(value: string | undefined | null, fallback: string, maxLen: number): string {
  const cleaned = (value || '').trim();
  const resolved = cleaned.length > 0 ? cleaned : fallback;
  return resolved.slice(0, maxLen);
}

function clampOptional(value: string | undefined | null, maxLen: number): string {
  return (value || '').trim().slice(0, maxLen);
}

/**
 * Synchronizes authenticated Google / Firebase user records into Firestore
 * using schema-strict create (setDoc with createdAt) vs update (updateDoc with mutable keys).
 */
export async function syncFirebaseUserProfileToFirestore(
  user: UserAccount,
  profile?: UserProfile | null,
  settings?: UserSettings | null
): Promise<void> {
  const run = async () => {
    const fbUser = auth.currentUser;
    if (!fbUser || fbUser.uid !== user.uid) return;
    // Firestore rules require email_verified == true for owner writes
    if (!fbUser.emailVerified) return;

    const safeEmail = clampNonEmpty(user.email || fbUser.email, 'user@pamz.local', 254);
    const safeDisplayName = clampNonEmpty(
      user.displayName || fbUser.displayName,
      'PAMZ Listener',
      100
    );
    const safePhotoUrl = clampOptional(user.photoUrl || fbUser.photoURL, 1000);
    const safeCountry = clampOptional(user.country || 'GLOBAL', 8) || 'GLOBAL';
    const safeLanguage = clampOptional(user.language || 'en', 12) || 'en';
    const createRole =
      user.role === 'admin' && safeEmail.toLowerCase() === 'pamzpromax@gmail.com'
        ? 'admin'
        : 'user';

    const userRef = doc(db, 'users', user.uid);
    const userPath = `users/${user.uid}`;
    let userExists = false;
    try {
      const snap = await getDoc(userRef);
      userExists = snap.exists();
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, userPath);
    }

    if (!userExists) {
      try {
        await setDoc(userRef, {
          uid: user.uid,
          email: safeEmail,
          displayName: safeDisplayName,
          photoUrl: safePhotoUrl,
          role: createRole,
          status: 'active',
          country: safeCountry,
          language: safeLanguage,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, userPath);
      }
    } else {
      try {
        await updateDoc(userRef, {
          displayName: safeDisplayName,
          photoUrl: safePhotoUrl,
          country: safeCountry,
          language: safeLanguage,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, userPath);
      }
    }

    if (profile) {
      const profileRef = doc(db, 'user_profiles', user.uid);
      const profilePath = `user_profiles/${user.uid}`;
      let profileExists = false;
      try {
        const snap = await getDoc(profileRef);
        profileExists = snap.exists();
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, profilePath);
      }

      const profDisplayName = clampNonEmpty(profile.displayName, safeDisplayName, 100);
      const profEmail = clampNonEmpty(profile.email, safeEmail, 254);
      const profAvatarUrl = clampOptional(profile.avatarUrl || safePhotoUrl, 1000);
      const profBio = clampOptional(profile.bio, 500);
      const profCountry = clampOptional(profile.country || safeCountry, 8) || 'GLOBAL';
      const profTimezone = clampOptional(profile.timezone || 'UTC', 64) || 'UTC';

      if (!profileExists) {
        try {
          await setDoc(profileRef, {
            userId: user.uid,
            displayName: profDisplayName,
            email: profEmail,
            avatarUrl: profAvatarUrl,
            bio: profBio,
            country: profCountry,
            timezone: profTimezone,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, profilePath);
        }
      } else {
        try {
          await updateDoc(profileRef, {
            displayName: profDisplayName,
            avatarUrl: profAvatarUrl,
            bio: profBio,
            country: profCountry,
            timezone: profTimezone,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, profilePath);
        }
      }
    }

    if (settings) {
      const settingsRef = doc(db, 'user_settings', user.uid);
      const settingsPath = `user_settings/${user.uid}`;
      let settingsExists = false;
      try {
        const snap = await getDoc(settingsRef);
        settingsExists = snap.exists();
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, settingsPath);
      }

      const validTheme = (['dark', 'light', 'system'] as const).includes(settings.theme)
        ? settings.theme
        : 'dark';
      const validAudioQuality = (['low', 'standard', 'high', 'lossless'] as const).includes(
        settings.audioQuality
      )
        ? settings.audioQuality
        : 'high';
      const validVideoQuality = (['480p', '720p', '1080p', 'auto'] as const).includes(
        settings.videoQuality
      )
        ? settings.videoQuality
        : '720p';
      const validDownloadQuality = (['standard', 'high'] as const).includes(settings.downloadQuality)
        ? settings.downloadQuality
        : 'high';
      const validTextScale = (['sm', 'md', 'lg'] as const).includes(settings.textScale)
        ? settings.textScale
        : 'md';
      const validAudioOutput = (['speaker', 'wired', 'bluetooth'] as const).includes(
        settings.audioOutput
      )
        ? settings.audioOutput
        : 'speaker';
      const validSpeed =
        typeof settings.playbackSpeed === 'number' &&
        Number.isFinite(settings.playbackSpeed) &&
        settings.playbackSpeed >= 0.5 &&
        settings.playbackSpeed <= 3.0
          ? settings.playbackSpeed
          : 1;
      const validSettingsLang = clampOptional(settings.language || 'en', 12) || 'en';

      const validDownloadNetworkMode = (['wifi_only', 'mobile_only', 'any'] as const).includes(
        settings.downloadNetworkMode as 'wifi_only' | 'mobile_only' | 'any'
      )
        ? settings.downloadNetworkMode
        : 'wifi_only';
      const validOperatingMode = (['automatic', 'online', 'offline'] as const).includes(
        settings.operatingMode as 'automatic' | 'online' | 'offline'
      )
        ? settings.operatingMode
        : 'automatic';

      const mutableSettings = {
        theme: validTheme,
        audioQuality: validAudioQuality,
        videoQuality: validVideoQuality,
        downloadQuality: validDownloadQuality,
        wifiOnlyDownloads: Boolean(settings.wifiOnlyDownloads),
        downloadNetworkMode: validDownloadNetworkMode,
        operatingMode: validOperatingMode,
        autoplay: Boolean(settings.autoplay),
        backgroundPlayback: Boolean(settings.backgroundPlayback),
        playbackSpeed: validSpeed,
        subtitlesEnabled: Boolean(settings.subtitlesEnabled),
        textScale: validTextScale,
        language: validSettingsLang,
        notificationsEnabled: Boolean(settings.notificationsEnabled),
        audioOutput: validAudioOutput,
        twoFactorEnabled: Boolean(settings.twoFactorEnabled),
        updatedAt: serverTimestamp(),
      };

      if (!settingsExists) {
        try {
          await setDoc(settingsRef, {
            userId: user.uid,
            ...mutableSettings,
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, settingsPath);
        }
      } else {
        try {
          await updateDoc(settingsRef, mutableSettings);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, settingsPath);
        }
      }
    }
  };

  syncChain = syncChain.then(run, run);
  return syncChain;
}
