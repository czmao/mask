(() => {
  "use strict";

  // 材质只决定如何画已经取好色的单元。色板、排布和覆盖区域由 mosaic.js 共用。
  const groups = [
    ["拼贴材质", [window.MosaicBeadMaterial, window.MosaicCeramicMaterial, window.MosaicSequinMaterial]],
    ["宝石与珠光", [window.MosaicGemstoneMaterial, window.MosaicPearlMaterial, window.MosaicShellMaterial]],
    ["立体材质", [window.MosaicWaterMaterial, window.MosaicMarbleMaterial, window.MosaicFlowerMaterial]],
    ["卡通人物", [window.MosaicCartoonMaterial, window.MosaicBikiniBottomMaterial]],
  ];
  window.MosaicMaterials = groups.flatMap(([category, items]) => items.map(material => ({ ...material, category })));
})();
