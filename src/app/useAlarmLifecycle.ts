import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { getSkippedRefillAttempt, type RefillAttempt } from '../alarmScheduling';
import {
  type StoredAlarmDefinition,
  markDueCyclesRinging,
} from '../alarmStorage';
import { AppError, type ErrorCode, errorCodeOf } from '../errorCatalog';
import type { SuppressionWarningKind } from '../homeStatus';
import { describeErrorIn, noticeFromCodeIn } from '../i18n';
import { localizedNotice } from '../i18n/localizedNotice';
import { summarizeAlarmDiagnostics } from '../localAlarmDiagnostics';
import type { ReconciledState } from '../reconcileGate';
import { recoverPendingAlarmCancellations, recoverPendingAlarmEdits } from './platform/alarmServices';
import { subscribeAppState } from './platform/appStateEdge';
import { reconcileSuppressions } from './platform/coordinators';
import { storageReset } from './platform/gateways';
import { createLifecycleQueue } from './core/lifecycleQueue';
import type { ScheduleRefillTrigger } from './core/refillCoordinator';
import type {
  AlarmsRef,
  MessagesNow,
  SetCurrentAlarms,
  SetNotice,
  TextRef,
} from './types';

export interface AlarmLifecycleInput {
  isLoaded: boolean;
  alarmsRef: AlarmsRef;
  messagesNow: MessagesNow;
  textRef: TextRef;
  setNotice: SetNotice;
  setCurrentAlarms: SetCurrentAlarms;
  setSuppressionWarning(warning: SuppressionWarningKind | null): void;
  setLoadFailed(failed: boolean): void;
  setLoadFailureCode(code: ErrorCode | null): void;
  setIsLoaded(loaded: boolean): void;
  setIsComposerOpen(open: boolean): void;
  recordRefill(attempt: RefillAttempt): void;
  recoverSnoozes(): Promise<boolean>;
  reconcileWithQueue(
    knownAlarms: StoredAlarmDefinition[],
    options?: { cancellationPending?: boolean; deferCheckIns?: boolean },
  ): Promise<ReconciledState>;
  refillEnabledSchedules(
    trigger: ScheduleRefillTrigger,
    knownAlarms: readonly StoredAlarmDefinition[],
  ): Promise<StoredAlarmDefinition[] | null>;
  refreshNotificationDelivery(): Promise<void>;
}

export function useAlarmLifecycle({
  isLoaded,
  alarmsRef,
  messagesNow,
  textRef,
  setNotice,
  setCurrentAlarms,
  setSuppressionWarning,
  setLoadFailed,
  setLoadFailureCode,
  setIsLoaded,
  setIsComposerOpen,
  recordRefill,
  recoverSnoozes,
  reconcileWithQueue,
  refillEnabledSchedules,
  refreshNotificationDelivery,
}: AlarmLifecycleInput): void {
  const [enqueue] = useState(createLifecycleQueue);
  useEffect(() => {
    let mounted = true;

    void enqueue(async () => {
      if (!mounted) return;
      let published = false;
      // Opt in when starting Metro with EXPO_PUBLIC_ALARM_DIAGNOSTICS=1.
      const diagnostics = typeof __DEV__ !== 'undefined' && __DEV__ &&
        process.env.EXPO_PUBLIC_ALARM_DIAGNOSTICS === '1';
      let journalRecovery: 'complete' | 'incomplete' | 'reset_pending' | 'failed' = 'failed';
      let snoozeRecoveryComplete: boolean | undefined;
      let diagnosticAlarms: StoredAlarmDefinition[] | undefined;
      let queueSafeToRefill: boolean | undefined;
      function reportDiagnostics() {
        if (!diagnostics || !mounted) return;
        console.info('Alarm diagnostics', summarizeAlarmDiagnostics(true, '1', {
          native: Platform.OS !== 'web',
          queueSafeToRefill,
          journalRecovery,
          snoozeRecoveryComplete,
          alarms: diagnosticAlarms,
          nowMs: Date.now(),
        }));
      }

      try {
        let cancellationRecoveryFailed = false;
        if (await storageReset.hasPendingReset()) {
          // An earlier reset stopped halfway: stay on the recovery card so the
          // user can finish it. Nothing is resumed automatically.
          journalRecovery = 'reset_pending';
          throw new AppError('STORAGE_RESET_PENDING');
        }
        try {
          if ((await storageReset.readAmbiguousCount()) > 0 && mounted) {
            setNotice(
              localizedNotice(
                (t) => ({ tone: 'danger', text: t.messages.settings.ambiguousWarning }),
                textRef.current,
              ),
            );
          }
        } catch {
          // Advisory only; never blocks startup.
        }
        try {
          await recoverPendingAlarmCancellations();
        } catch {
          cancellationRecoveryFailed = true;
          if (mounted) {
            setNotice(noticeFromCodeIn(messagesNow(), 'CANCEL_RECOVERY_INCOMPLETE'));
          }
        }
        let editRecoveryFailed = false;
        try {
          await recoverPendingAlarmEdits();
        } catch (error) {
          editRecoveryFailed = true;
          if (mounted) {
            setNotice(describeErrorIn(messagesNow(), error, 'EDIT_CLEANUP_INCOMPLETE'));
          }
        }
        // Finish or report half-done stops before anything is marked due.
        const reconciled = await reconcileSuppressions();
        if (mounted) {
          setSuppressionWarning(
            reconciled.state === 'ok' ? null : reconciled.state,
          );
        }
        snoozeRecoveryComplete = await recoverSnoozes();
        let restored = await markDueCyclesRinging(Date.now(), 'launch');
        if (!mounted) return;
        setCurrentAlarms(restored);
        setIsComposerOpen(false);
        setIsLoaded(true);
        published = true;
        journalRecovery = cancellationRecoveryFailed || editRecoveryFailed || reconciled.state !== 'ok'
          ? 'incomplete'
          : 'complete';

        return async (isCurrent) => {
          if (!isCurrent() || !mounted || alarmsRef.current !== restored) return;
          // A refill adds reservations and must account for existing requests. It only
          // follows a fresh, verified reconciliation; otherwise it waits for the
          // next launch or return to the app.
          let safeToRefill = !cancellationRecoveryFailed && !editRecoveryFailed;
          if (!safeToRefill) queueSafeToRefill = false;
          if (Platform.OS !== 'web' && safeToRefill) {
            // Compare with the OS queue before any refill adds new reservations.
            const before = alarmsRef.current;
            const state = await reconcileWithQueue(restored, { deferCheckIns: true });
            if (!isCurrent() || !mounted || alarmsRef.current !== before) return;
            if (state.freshness === 'fresh') {
              restored = state.alarms;
              setCurrentAlarms(restored);
            }
            safeToRefill = state.safeToRefill;
            queueSafeToRefill = safeToRefill;
          }

          if (
            Platform.OS !== 'web' &&
            restored.some((definition) => definition.enabled)
          ) {
            if (!safeToRefill) {
              // Startup does not refill until the stop and edit are finished.
              recordRefill(getSkippedRefillAttempt(restored));
            } else {
              const before = alarmsRef.current;
              const next = await refillEnabledSchedules('startup', restored);
              if (!isCurrent() || !mounted || alarmsRef.current !== before) return;
              if (next) {
                setCurrentAlarms(next);
                // Only now may repair use spare capacity for check-ins.
                const repaired = await reconcileWithQueue(next);
                if (isCurrent() && mounted && alarmsRef.current === next &&
                    repaired.freshness === 'fresh') {
                  setCurrentAlarms(repaired.alarms);
                }
              }
            }
          }
          diagnosticAlarms = alarmsRef.current;
          reportDiagnostics();
        };
      } catch (error) {
        if (mounted) {
          setLoadFailureCode(errorCodeOf(error, 'STORAGE_READ_FAILED'));
          setLoadFailed(true);
        }
      } finally {
        if (mounted && !published) {
          setIsLoaded(true);
          reportDiagnostics();
        }
      }
    }).catch((error: unknown) => {
      if (mounted) {
        setNotice(describeErrorIn(messagesNow(), error, 'REFILL_FAILED'));
      }
    });

    return () => {
      mounted = false;
    };
  }, [
    enqueue,
    reconcileWithQueue,
    recordRefill,
    recoverSnoozes,
    refillEnabledSchedules,
    setCurrentAlarms,
  ]);

  useEffect(() => {
    if (Platform.OS === 'web' || !isLoaded) {
      return;
    }

    void refreshNotificationDelivery();
    let mounted = true;
    const unsubscribe = subscribeAppState((state) => {
      if (state !== 'active') {
        return;
      }
      // Notifications can be turned off in Settings while the app is away.
      void refreshNotificationDelivery();
      // Occurrences stopped from a notification are only replaced while the
      // app runs, so returning to it tops the schedule back up.
      void enqueue(async () => {
        if (!mounted || await storageReset.hasPendingReset()) return;
        let cancellationRecoveryFailed = false;
        try {
          await recoverPendingAlarmCancellations();
        } catch {
          cancellationRecoveryFailed = true;
          if (mounted) {
            setNotice(noticeFromCodeIn(messagesNow(), 'CANCEL_RECOVERY_INCOMPLETE'));
          }
        }
        let editRecoveryFailed = false;
        try {
          await recoverPendingAlarmEdits();
        } catch (error) {
          editRecoveryFailed = true;
          if (mounted) {
            setNotice(describeErrorIn(messagesNow(), error, 'EDIT_CLEANUP_INCOMPLETE'));
          }
        }
        if (!mounted) return;
        const reconciled = await reconcileSuppressions();
        if (!mounted) return;
        setSuppressionWarning(
          reconciled.state === 'ok' ? null : reconciled.state,
        );
        await recoverSnoozes();
        if (!mounted) return;
        const beforeClassification = alarmsRef.current;
        const restored = await markDueCyclesRinging(Date.now(), 'resume');
        if (!mounted || alarmsRef.current !== beforeClassification) return;
        setCurrentAlarms(restored);
        if (alarmsRef.current.some((alarm) => alarm.enabled)) {
          if (cancellationRecoveryFailed || editRecoveryFailed) {
            recordRefill(getSkippedRefillAttempt(restored));
            return;
          }
          return async (isCurrent) => {
            if (!isCurrent() || !mounted || alarmsRef.current !== restored) return;
            const before = alarmsRef.current;
            const state = await reconcileWithQueue(before, { deferCheckIns: true });
            if (!isCurrent() || !mounted || alarmsRef.current !== before) return;
            if (state.freshness === 'fresh') {
              setCurrentAlarms(state.alarms);
            }
            if (state.safeToRefill) {
              const beforeRefill = alarmsRef.current;
              const next = await refillEnabledSchedules(
                'foreground',
                state.alarms,
              );
              if (
                isCurrent() && mounted && next && alarmsRef.current === beforeRefill
              ) {
                setCurrentAlarms(next);
                // Only now may repair use spare capacity for check-ins.
                const repaired = await reconcileWithQueue(next);
                if (isCurrent() && mounted && alarmsRef.current === next &&
                    repaired.freshness === 'fresh') {
                  setCurrentAlarms(repaired.alarms);
                }
              }
            } else {
              recordRefill(getSkippedRefillAttempt(state.alarms));
            }
          };
        }
      }).catch((error: unknown) => {
        if (mounted) {
          setNotice(describeErrorIn(messagesNow(), error, 'STORAGE_READ_FAILED'));
        }
      });
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [
    isLoaded,
    enqueue,
    reconcileWithQueue,
    recordRefill,
    recoverSnoozes,
    refillEnabledSchedules,
    refreshNotificationDelivery,
    setCurrentAlarms,
  ]);
}
