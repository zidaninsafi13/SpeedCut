import { getProjectDuration } from '../store/useEditorStore';
import type { EditorProject } from '../types/project';
import { getCanvasResolution } from './download';

function hexToRgbArray(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [1, 1, 1];
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [
    Number.isFinite(r) ? Number(r.toFixed(3)) : 1,
    Number.isFinite(g) ? Number(g.toFixed(3)) : 1,
    Number.isFinite(b) ? Number(b.toFixed(3)) : 1,
  ];
}

/**
 * Generates an Adobe After Effects ExtendScript (.jsx) file.
 * Run via: File -> Scripts -> Run Script File...
 */
export function generateAfterEffectsJsx(project: EditorProject): string {
  const { width, height } = getCanvasResolution(project.aspectRatio);
  const fps = Math.max(1, project.fps || 30);
  const duration = Math.max(1, Number(getProjectDuration(project).toFixed(3)));
  const accentRgb = hexToRgbArray(project.captions.accentColor || '#F59E0B');

  const payload = {
    name: project.name || 'SpeedCut Comp',
    width,
    height,
    fps,
    duration,
    accentRgb,
    captions: {
      enabled: project.captions.enabled,
      fontSizePx: project.captions.fontSizePx,
      yPositionPercent: project.captions.yPositionPercent,
      segments: project.captions.segments.map((s) => ({
        text: s.text,
        startSec: s.startSec,
        endSec: s.endSec,
      })),
    },
    mainTrack: project.mainTrack.map((c) => {
      const asset = project.assets.find((a) => a.id === c.assetId);
      return {
        fileName: asset?.name || 'main_video.mp4',
        sourceStartSec: c.sourceStartSec,
        sourceEndSec: c.sourceEndSec,
        timelineStartSec: c.timelineStartSec,
        timelineEndSec: c.timelineEndSec,
        scale: c.scale || 1,
      };
    }),
    brollTrack: project.brollTrack.map((b) => {
      const asset = b.assetId ? project.assets.find((a) => a.id === b.assetId) : null;
      return {
        fileName: asset?.name || '',
        keyword: b.keyword,
        timelineStartSec: b.timelineStartSec,
        timelineEndSec: b.timelineEndSec,
        opacity: b.opacity,
      };
    }),
    motionTrack: project.motionTrack.map((m) => ({
      type: m.type,
      title: m.props.title || m.type,
      subtitle: m.props.subtitle || '',
      timelineStartSec: m.timelineStartSec,
      timelineEndSec: m.timelineEndSec,
    })),
  };

  return `// SpeedCut AI — After Effects ExtendScript
// Cara pakai: After Effects -> File -> Scripts -> Run Script File...
(function () {
  var data = ${JSON.stringify(payload, null, 2)};

  app.beginUndoGroup("SpeedCut AI Import: " + data.name);

  function findFootageByName(fileName) {
    if (!fileName) return null;
    for (var i = 1; i <= app.project.numItems; i++) {
      var item = app.project.item(i);
      if (item instanceof FootageItem && item.name === fileName) {
        return item;
      }
    }
    return null;
  }

  var comp = app.project.items.addComp(
    data.name,
    data.width,
    data.height,
    1.0,
    data.duration,
    data.fps
  );

  // 1. Main Video Track + Jump-Cut Scale keyframes
  for (var i = 0; i < data.mainTrack.length; i++) {
    var clip = data.mainTrack[i];
    var footage = findFootageByName(clip.fileName);
    var layer;
    if (footage) {
      layer = comp.layers.add(footage);
    } else {
      layer = comp.layers.addSolid([0.1, 0.16, 0.25], clip.fileName + " (relink)", data.width, data.height, 1.0, data.duration);
    }
    layer.name = "Main_" + (i + 1) + "_" + clip.fileName;
    layer.startTime = clip.timelineStartSec - clip.sourceStartSec;
    layer.inPoint = clip.timelineStartSec;
    layer.outPoint = clip.timelineEndSec;

    var scaleProp = layer.property("Transform").property("Scale");
    var pct = clip.scale * 100;
    scaleProp.setValueAtTime(clip.timelineStartSec, [pct, pct]);
  }

  // 2. B-Roll Track
  for (var b = 0; b < data.brollTrack.length; b++) {
    var br = data.brollTrack[b];
    var brFootage = findFootageByName(br.fileName);
    var brLayer;
    if (brFootage) {
      brLayer = comp.layers.add(brFootage);
    } else {
      brLayer = comp.layers.addSolid([0.07, 0.3, 0.28], "B-Roll: " + br.keyword, data.width, data.height, 1.0, data.duration);
    }
    brLayer.name = "BRoll_" + (b + 1) + "_" + br.keyword;
    brLayer.startTime = br.timelineStartSec;
    brLayer.inPoint = br.timelineStartSec;
    brLayer.outPoint = br.timelineEndSec;
    brLayer.property("Transform").property("Opacity").setValue(Math.round(br.opacity * 100));
  }

  // 3. Motion Overlay Callouts (native Text/Guide layers)
  for (var m = 0; m < data.motionTrack.length; m++) {
    var mo = data.motionTrack[m];
    var mLayer = comp.layers.addText(mo.title + (mo.subtitle ? "\\r" + mo.subtitle : ""));
    mLayer.name = "Motion_" + (m + 1) + "_" + mo.type;
    mLayer.inPoint = mo.timelineStartSec;
    mLayer.outPoint = mo.timelineEndSec;
    mLayer.property("Transform").property("Position").setValue([data.width / 2, data.height * 0.24]);
  }

  // 4. Native Caption Text Layers
  if (data.captions && data.captions.enabled) {
    var yPos = (data.captions.yPositionPercent / 100) * data.height;
    for (var c = 0; c < data.captions.segments.length; c++) {
      var seg = data.captions.segments[c];
      var tLayer = comp.layers.addText(seg.text);
      tLayer.name = "Caption_" + (c + 1);
      tLayer.inPoint = seg.startSec;
      tLayer.outPoint = seg.endSec;

      var textProp = tLayer.property("Source Text");
      var textDoc = textProp.value;
      textDoc.fontSize = Math.round(data.captions.fontSizePx * (data.width / 420));
      textDoc.fillColor = data.accentRgb;
      textDoc.justification = ParagraphJustification.CENTER_JUSTIFY;
      textProp.setValue(textDoc);

      tLayer.property("Transform").property("Position").setValue([data.width / 2, yPos]);
    }
  }

  comp.openInViewer();
  app.endUndoGroup();
  alert("SpeedCut AI: Komposisi '" + data.name + "' berhasil dibuat!");
})();
`;
}
