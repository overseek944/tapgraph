// @ts-check
/**
 * Small non-cryptographic string hash (cyrb53, two seeds). Pure JavaScript on
 * purpose: src/core runs unchanged in Node and inside the Chrome extension,
 * so state ids computed live in the browser match the ones in graph.json.
 */
function cyrb53(str, seed) {
  let h1 = 0xdeadbeef ^ seed; let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** @param {string} s */
export const hash = (s) => (cyrb53(s, 1).toString(36) + cyrb53(s, 2).toString(36)).slice(0, 12);
