// Polyfills mínimos para executar o código do servidor no navegador (modo demonstração).
import { Buffer } from 'buffer';

globalThis.Buffer = globalThis.Buffer || Buffer;
globalThis.process = globalThis.process || { env: {} };
globalThis.process.env = globalThis.process.env || {};
// Custo do scrypt reduzido APENAS na demonstração (scrypt em JavaScript puro no navegador).
globalThis.__ERP_SCRYPT_N__ = 2 ** 12;
