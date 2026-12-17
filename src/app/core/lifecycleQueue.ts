type Maintenance = (isCurrent: () => boolean) => Promise<void>;

/** Order recovery independently of native queue maintenance. */
export function createLifecycleQueue() {
  let recoveryTail = Promise.resolve();
  let maintenanceTail = Promise.resolve();
  let latestRecovery = 0;

  return function enqueue(
    recover: () => Promise<Maintenance | void>,
  ): Promise<void> {
    const operation = recoveryTail.then(async () => {
      const recovery = ++latestRecovery;
      const maintain = await recover();
      if (!maintain) return;

      const maintenance = maintenanceTail.then(() =>
        maintain(() => recovery === latestRecovery),
      );
      maintenanceTail = maintenance.catch(() => undefined);
      return { maintenance };
    });
    recoveryTail = operation.then(() => undefined, () => undefined);
    return operation.then((result) => result?.maintenance);
  };
}
