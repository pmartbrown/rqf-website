/* Shared currency parsing for funding forms and calculators.
   Works in the browser (window.parseMoney) and in Node tests (module.exports). */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) {
    root.parseMoney = api.parseMoney;
    root.formatMoneyInput = api.formatMoneyInput;
    root.dealMinimum = api.dealMinimum;
    root.DEFAULT_DEAL_MINIMUMS = api.DEFAULT_DEAL_MINIMUMS;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var DEFAULT_DEAL_MINIMUMS = {
    EMD: 3000,
    DC: 10000,
    ECHO: 10000,
    STACK: 10000,
    HARDMONEY: 50000
  };

  function parseMoney(raw) {
    if (raw == null) return NaN;
    var s = String(raw).trim();
    if (!s) return NaN;
    s = s.replace(/[$€£,\s_\u00a0\u202f]/g, '');
    if (!s) return NaN;
    var mult = 1;
    var last = s.charAt(s.length - 1);
    if (last === 'k' || last === 'K') {
      mult = 1000;
      s = s.slice(0, -1);
    } else if (last === 'm' || last === 'M') {
      mult = 1000000;
      s = s.slice(0, -1);
    }
    // 610.000 / 1.234.567 are thousands groups, not decimals.
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
    var n = Number(s) * mult;
    return isFinite(n) ? n : NaN;
  }

  function formatMoneyInput(raw) {
    var n = parseMoney(raw);
    if (!(n > 0)) return '';
    return Math.round(n).toLocaleString('en-US');
  }

  function dealMinimum(dealType, liveMinimums) {
    if (liveMinimums && liveMinimums[dealType] && +liveMinimums[dealType].threshold_amount > 0) {
      return +liveMinimums[dealType].threshold_amount;
    }
    return DEFAULT_DEAL_MINIMUMS[dealType] || 0;
  }

  return {
    parseMoney: parseMoney,
    formatMoneyInput: formatMoneyInput,
    dealMinimum: dealMinimum,
    DEFAULT_DEAL_MINIMUMS: DEFAULT_DEAL_MINIMUMS
  };
});
