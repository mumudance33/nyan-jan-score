declare const __APP_VERSION__: string;

export const appVersion = __APP_VERSION__;

async function updateRegistration(registration: ServiceWorkerRegistration): Promise<void> {
  let timer = 0;
  try {
    await Promise.race([
      registration.update(),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('更新の確認が時間内に完了しませんでした。')), 30_000);
      }),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

function waitForWorker(worker: ServiceWorker): Promise<void> {
  if (worker.state === 'activated') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      worker.removeEventListener('statechange', check);
      reject(new Error('更新の準備が時間内に完了しませんでした。'));
    }, 30_000);
    function check() {
      if (worker.state !== 'activated' && worker.state !== 'redundant') return;
      window.clearTimeout(timer);
      worker.removeEventListener('statechange', check);
      if (worker.state === 'activated') resolve();
      else reject(new Error('更新の準備に失敗しました。'));
    }
    worker.addEventListener('statechange', check);
    check();
  });
}

export async function updateApp(): Promise<void> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(import.meta.env.BASE_URL, { cache: 'no-store', signal: controller.signal });
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
      throw new Error('更新データを取得できませんでした。');
    }
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
      if (registration) {
        await updateRegistration(registration);
        const worker = registration.installing || registration.waiting;
        if (worker) {
          if (worker.state === 'installed') worker.postMessage({ type: 'SKIP_WAITING' });
          await waitForWorker(worker);
        }
      }
    }
  } finally {
    window.clearTimeout(timeout);
  }
}
