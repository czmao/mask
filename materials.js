(() => {
  "use strict";

  // 材质只决定如何画已经取好色的单元。色板、排布和覆盖区域由 mosaic.js 共用。
  const groups = [
    ["拼贴材质", [window.MosaicBeadMaterial, window.MosaicShellMaterial, window.MosaicSequinMaterial]],
    ["宝石与珠光", [{ id: "diamond", label: "钻石" }, { id: "gemstone", label: "宝石" },
      window.MosaicPearlMaterial]],
    ["立体材质", [{ id: "water", label: "水珠" }, window.MosaicMarbleMaterial,
      { id: "flower", label: "花朵" }]],
  ];
  window.MosaicMaterials = groups.flatMap(([category, items]) => items.map(material => ({ ...material, category })));
})();
