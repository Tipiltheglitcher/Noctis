import React, { useCallback, useEffect, useState } from 'react';
import type { AppSettings, NavTab, StudentProfile, UpdateInfoDTO } from '@shared/types';
import { useSchoolData } from '@/hooks/useSchoolData';
import { bridgeSource } from '@/utils/source';
import { visibleTabs } from '@/utils/tabs';
import { applyThemeToDocument, DEFAULT_APP_SETTINGS } from '@/utils/theme';
import { BootScreen, OfflineBanner } from './components/AppStatus';
import { LoginView } from './components/LoginView';
import { Sidebar } from './components/Sidebar';
import { preloadViews, TabContent } from './components/TabContent';
import { TitleBar } from './components/TitleBar';
import { Toast } from './components/Toast';
import { UpdateModal } from './components/UpdateModal';

const notify = (title: string, body: string) => {
  window.pronoteAPI.system.notify(title, body).catch(() => {});
};

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const school = useSchoolData(bridgeSource, {
    refreshIntervalMinutes: settings.refreshIntervalMinutes,
    onNotify: notify,
  });
  const { profile, refresh, refreshing, isOffline } = school;

  const [appVersion, setAppVersion] = useState('');
  const [availableUpdate, setAvailableUpdate] = useState<UpdateInfoDTO | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateFeedback, setUpdateFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  useEffect(() => {
    applyThemeToDocument(settings);
  }, [settings]);

  useEffect(() => {
    const { system, updater } = window.pronoteAPI;
    system.getSettings().then(setSettings, () => {});
    updater.getVersion().then(setAppVersion, () => {});
    updater.checkForUpdates().then(
      (info) => info.updateAvailable && setAvailableUpdate(info),
      () => {}
    );
    const timer = setTimeout(preloadViews, 1200);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!profile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // AltGr est vu comme Ctrl+Alt : ne pas changer d'onglet quand on tape « # » ou « @ »
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        void refresh();
        return;
      }
      // `code` et non `key` : sur un clavier AZERTY, la touche 1 produit « & »
      const digit = e.code.match(/^(?:Digit|Numpad)([1-8])$/)?.[1];
      const tab = digit && visibleTabs(profile)[Number(digit) - 1];
      if (tab) {
        e.preventDefault();
        setActiveTab(tab);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [profile, refresh]);

  const { signIn, signOut } = school;
  const handleAuthenticated = useCallback(
    (next: StudentProfile) => {
      setActiveTab('dashboard');
      signIn(next);
    },
    [signIn]
  );

  const handleUpdateSettings = useCallback((partial: Partial<AppSettings>) => {
    // Affiché tout de suite ; la réponse est ignorée, sinon elle ferait revenir la couleur en arrière
    // pendant qu'on déplace le curseur
    setSettings((prev) => ({ ...prev, ...partial }));
    window.pronoteAPI.system.saveSettings(partial).catch(() => {});
  }, []);

  const handleManualUpdateCheck = async () => {
    setCheckingUpdate(true);
    setUpdateFeedback(null);
    try {
      const info = await window.pronoteAPI.updater.checkForUpdates();
      if (info.updateAvailable) setAvailableUpdate(info);
      else if (info.error) setUpdateFeedback({ text: `Vérification impossible : ${info.error}.`, isError: true });
      else setUpdateFeedback({ text: `Noctis est à jour (v${info.currentVersion}).`, isError: false });
    } catch {
      setUpdateFeedback({ text: 'Vérification impossible pour le moment.', isError: true });
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#060608] text-zinc-100 overflow-hidden">
      <TitleBar
        profile={profile}
        refreshing={refreshing}
        lastSyncedAt={school.lastSyncedAt}
        onRefresh={profile ? refresh : undefined}
      />

      {profile && isOffline && <OfflineBanner school={school} />}

      {school.status === 'booting' ? (
        <BootScreen />
      ) : !profile ? (
        <LoginView notice={school.loginNotice} onAuthenticated={handleAuthenticated} />
      ) : (
        <div
          className={`flex-1 min-h-0 flex overflow-hidden ${
            settings.sidebarPosition === 'right' ? 'flex-row-reverse' : 'flex-row'
          }`}
        >
          <Sidebar
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            profile={profile}
            undoneHomeworkCount={school.undoneHomeworkCount}
            unreadMessagesCount={school.unreadMessagesCount}
            compact={Boolean(settings.sidebarCompact)}
            position={settings.sidebarPosition}
            onLogout={signOut}
          />
          <main className="flex-1 min-w-0 overflow-y-auto obsidian-glow bg-[#07070A]">
            <TabContent
              tab={activeTab}
              profile={profile}
              school={school}
              settings={settings}
              onNavigate={setActiveTab}
              settingsPage={{
                appVersion,
                checkingUpdate,
                updateFeedback,
                onCheckUpdates: handleManualUpdateCheck,
                onUpdateSettings: handleUpdateSettings,
              }}
            />
          </main>
        </div>
      )}

      <Toast message={school.actionError} onDismiss={school.dismissActionError} />
      {availableUpdate && (
        <UpdateModal update={availableUpdate} onDismiss={() => setAvailableUpdate(null)} />
      )}
    </div>
  );
}
