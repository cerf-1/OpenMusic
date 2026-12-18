import { spawn } from 'node:child_process';

const python = process.platform === 'win32' ? 'python' : 'python3';
const server = spawn(python, ['dev_server.py', ...process.argv.slice(2)], {stdio: 'inherit'});

server.on('error', error => {
  console.error(`Could not start ${python}: ${error.message}`);
  process.exitCode = 1;
});

server.on('exit', (code, signal) => {
  process.exitCode = signal === 'SIGINT' ? 130 : (code ?? 1);
});
