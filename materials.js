(() => {
  "use strict";

  // 材质只决定如何画已经取好色的单元。色板、排布和覆盖区域由 mosaic.js 共用。
  const groups = [
    ["拼贴材质", [window.MosaicBeadMaterial, window.MosaicShellMaterial, { id: "sequins", label: "亮片" },
      { id: "flock", label: "植绒" }, { id: "metal", label: "金属" }]],
    ["宝石与珠光", [{ id: "diamond", label: "钻石" }, { id: "gemstone", label: "宝石" },
      { id: "pearl", label: "珍珠" }]],
    ["立体材质", [{ id: "water", label: "水珠" }, { id: "pill", label: "药片" },
      { id: "flower", label: "花朵" }]],
  ];
  window.MosaicMaterials = groups.flatMap(([category, items]) => items.map(material => ({ ...material, category })));
})();
