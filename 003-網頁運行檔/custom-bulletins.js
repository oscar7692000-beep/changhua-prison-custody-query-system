/**
 * 由「一鍵匯入新宣達.bat」自動產生之補充宣達事項（請勿手動刪除）
 */
(function () {
  const extraItems = [];
  if (window.BULLETINS_DATA && Array.isArray(extraItems) && extraItems.length) {
    window.BULLETINS_DATA.items.unshift(...extraItems);
  }
})();
