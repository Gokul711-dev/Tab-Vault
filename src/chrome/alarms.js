export const AUTO_SNAPSHOT_ALARM = 'tabvault-auto-snapshot';

/** Makes the alarm match settings: absent when disabled, periodic when enabled. */
export async function syncAutoSnapshotAlarm(settings, api = globalThis.chrome?.alarms) {
  if (!settings.autoSnapshotEnabled) {
    await api.clear(AUTO_SNAPSHOT_ALARM);
    return 'cleared';
  }
  const period = settings.autoSnapshotIntervalMinutes;
  const existing = await api.get(AUTO_SNAPSHOT_ALARM);
  if (existing && existing.periodInMinutes === period) return 'unchanged';
  await api.create(AUTO_SNAPSHOT_ALARM, { delayInMinutes: period, periodInMinutes: period });
  return 'created';
}
