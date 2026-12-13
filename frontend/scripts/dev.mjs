import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const url = 'http://localhost:5173/';
const probe = new AbortController();
const timeout = setTimeout(() => probe.abort(), 1500);

try {
  const response = await fetch(url, { signal: probe.signal });
  const html = await response.text();
  if (response.ok && html.includes('/@vite/client')) {
    console.log(`Frontend is already running at ${url}`);
    process.exit(0);
  }
  console.error(`Port 5173 is responding, but it is not this project's Vite server: ${url}`);
  process.exit(1);
} catch (error) {
  if (error?.name !== 'AbortError' && error?.cause?.code !== 'ECONNREFUSED') {
    console.error(`Could not check ${url}: ${error.message}`);
    process.exit(1);
  }
} finally {
  clearTimeout(timeout);
}

const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], {
  cwd: process.cwd(),
  stdio: 'inherit',
  windowsHide: true,
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => vite.kill(signal));
}

vite.once('error', (error) => {
  console.error(`Could not start Vite: ${error.message}`);
  process.exitCode = 1;
});
vite.once('exit', (code, signal) => {
  process.exitCode = code ?? (signal ? 1 : 0);
});
