// Keep the historical connection and review stores intact. Only the active
// expanded database is eligible for timer mutations; the old scopes remain
// accessible through the existing round selector.
export function combineRounds(legacy, active, legacyReviews, activeReviews) {
  const select = scope => scope === active.defaultScope ? active : legacy;
  const reviewStore = scope => scope === active.defaultScope ? activeReviews : legacyReviews;
  const database = {
    defaultScope: active.defaultScope,
    async scopes() {
      const current = await active.scopes();
      // The active event remains usable even if the historical connection is
      // sleeping or temporarily unavailable. Do not silently return fake data.
      let old;
      try { old = await legacy.scopes(); }
      catch { old = [{scope:legacy.defaultScope,entrants:null,unavailable:true}]; }
      return [...current, ...old.filter(x => !current.some(y=>x.scope===y.scope))];
    },
    players: (scope, options) => select(scope).players(scope, options),
    participantDetails: (scope,key) => select(scope).participantDetails(scope,key),
    timer: () => active.timer(),
    changeTimer: (body) => active.changeTimer(body),
    close: () => Promise.all([legacy.close(),active.close()]),
  };
  const reviews = {
    list: scope => reviewStore(scope).list(scope),
    put: (scope,...args) => reviewStore(scope).put(scope,...args),
    consumeLogin: key => legacyReviews.consumeLogin(key),
    clearLogin: key => legacyReviews.clearLogin(key),
  };
  return {database,reviews};
}
