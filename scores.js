// The worldwide top 10 of the one-player game, kept in a Firestore database.
(function (root) {
  'use strict';

  // From the Firebase console. Both are public by design: firestore.rules decides what anyone
  // may do. While they are empty, the game shows nothing about top scores.
  const CONFIG = { projectId: '', apiKey: '' };

  const SERVER = 'https://firestore.googleapis.com/v1';
  const TOP = 10;
  const NAME_LENGTH = 10;
  const TIMEOUT_MS = 8000;

  // Letters and digits of any language, and single spaces. Empty if nothing is left.
  function cleanName(text) {
    const name = String(text || '').replace(/[^\p{L}\p{N} ]/gu, '').replace(/ +/g, ' ').trim();
    return [...name].slice(0, NAME_LENGTH).join('').trim();
  }

  class Scores {
    constructor(config = CONFIG, fetcher = (...args) => root.fetch(...args)) {
      this.config = config;
      this.fetcher = fetcher;
      this.list = null; // the latest top 10, or null while unknown
    }

    get enabled() {
      return Boolean(this.config.projectId && this.config.apiKey);
    }

    async request(action, body) {
      const { projectId, apiKey } = this.config;
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
      try {
        const url = `${SERVER}/projects/${projectId}/databases/(default)/documents:${action}?key=${apiKey}`;
        const response = await this.fetcher(url, { method: 'POST', body: JSON.stringify(body), signal: abort.signal });
        if (!response.ok) throw new Error(`Top scores: ${response.status}`);
        return await response.json();
      } finally {
        clearTimeout(timer);
      }
    }

    async load() {
      const rows = await this.request('runQuery', {
        structuredQuery: {
          from: [{ collectionId: 'scores' }],
          orderBy: [{ field: { fieldPath: 'score' }, direction: 'DESCENDING' }],
          limit: TOP,
        },
      });
      this.list = rows.filter((row) => row.document).map(({ document }) => ({
        id: document.name.split('/').pop(),
        name: cleanName(document.fields.name.stringValue) || '?',
        score: Number(document.fields.score.integerValue) || 0,
      }));
      return this.list;
    }

    // Unknown list: false, so nobody is asked for a name that cannot be saved.
    qualifies(score) {
      if (!this.list || score <= 0) return false;
      return this.list.length < TOP || score > this.list[this.list.length - 1].score;
    }

    // Returns the id of the new entry.
    async save(name, score, lines) {
      const id = Array.from(root.crypto.getRandomValues(new Uint8Array(10)), (n) => n.toString(16).padStart(2, '0')).join('');
      await this.request('commit', {
        writes: [{
          update: {
            name: `projects/${this.config.projectId}/databases/(default)/documents/scores/${id}`,
            fields: {
              name: { stringValue: cleanName(name) },
              score: { integerValue: String(score) },
              lines: { integerValue: String(lines) },
            },
          },
          updateTransforms: [{ fieldPath: 'at', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: { exists: false },
        }],
      });
      return id;
    }
  }

  const api = { Scores, cleanName, NAME_LENGTH };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Top = api;
})(typeof window === 'undefined' ? globalThis : window);
