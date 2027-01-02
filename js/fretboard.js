// =========================================================
// SINGINGBLADE SVG FRETBOARD RENDERER (Vertical + Horizontal)
// Shared across Drills, Heatmap, and Sandbox Mode
// Supports accessibility-safe guess animations on markers
// =========================================================
import { TUNINGS, getStringInfo } from './theory.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SINGLE_INLAYS = new Set([3, 5, 7, 9]);
const DOUBLE_INLAYS = new Set([12]);

function svgEl(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = text;
  return node;
}

function appendSvgDefs(svg, idPrefix, isVertical) {
  const defs = svgEl('defs');
  const gradId = `${idPrefix}-woodGrad`;
  const filterId = `${idPrefix}-textShadow`;

  const grad = svgEl('linearGradient', {
    id: gradId,
    x1: '0',
    y1: '0',
    x2: isVertical ? '1' : '0',
    y2: isVertical ? '0' : '1',
  });
  grad.append(
    svgEl('stop', { offset: '0%', 'stop-color': 'var(--wood-top)' }),
    svgEl('stop', { offset: '100%', 'stop-color': 'var(--wood-bottom)' })
  );
  defs.append(grad);

  const filter = svgEl('filter', {
    id: filterId,
    x: '-25%',
    y: '-25%',
    width: '150%',
    height: '150%',
  });
  filter.append(
    svgEl('feDropShadow', {
      dx: '0',
      dy: '1',
      stdDeviation: '1',
      'flood-color': '#050814',
      'flood-opacity': '0.82',
    })
  );
  defs.append(filter);

  svg.append(defs);
  return { gradId, filterId };
}

function appendMarkerCircle(svg, cx, cy, radius, marker) {
  const gAttrs = { style: 'pointer-events: none;' };
  if (marker.opacity !== undefined) gAttrs.opacity = marker.opacity;
  if (marker.anim === 'correct') gAttrs.class = 'marker-anim-correct';
  else if (marker.anim === 'wrong') gAttrs.class = 'marker-anim-wrong';

  const g = svgEl('g', gAttrs);

  if (marker.anim === 'correct') {
    g.append(
      svgEl('circle', {
        cx,
        cy,
        r: radius + 4,
        fill: 'none',
        stroke: '#22c55e',
        'stroke-width': 3,
        class: 'marker-ring-pulse',
      })
    );
  }

  g.append(
    svgEl('circle', {
      cx,
      cy,
      r: radius,
      fill: marker.color,
      stroke: marker.stroke || '#0c1322',
      'stroke-width': marker.strokeWidth ?? 2.3,
    })
  );

  const label = String(marker.label ?? '');
  if (label) {
    const fontSize = label.length > 3 ? (radius > 15 ? 9.5 : 8) : (radius > 15 ? 14 : 11);
    g.append(
      svgEl(
        'text',
        {
          x: cx,
          y: cy + fontSize * 0.35,
          'text-anchor': 'middle',
          fill: marker.textColor || '#0c1322',
          'font-size': String(fontSize),
          'font-weight': '900',
        },
        label
      )
    );
  }
  svg.append(g);
}

function appendMutedMark(svg, cx, cy, size) {
  const g = svgEl('g', { style: 'pointer-events: none;', opacity: '0.82' });
  const r = size * 0.5;
  g.append(
    svgEl('line', {
      x1: cx - r,
      y1: cy - r,
      x2: cx + r,
      y2: cy + r,
      stroke: '#e05a47',
      'stroke-width': 3,
      'stroke-linecap': 'round',
    }),
    svgEl('line', {
      x1: cx + r,
      y1: cy - r,
      x2: cx - r,
      y2: cy + r,
      stroke: '#e05a47',
      'stroke-width': 3,
      'stroke-linecap': 'round',
    })
  );
  svg.append(g);
}

export function fitSvgToBox(svgNode, boxNode, vb) {
  if (!svgNode || !boxNode) return;
  const rect = boxNode.getBoundingClientRect();
  if (rect.width < 12 || rect.height < 12 || !vb || vb.w <= 0 || vb.h <= 0) return;

  const scale = Math.min(rect.width / vb.w, rect.height / vb.h);
  const drawW = Math.max(1, Math.floor(vb.w * scale));
  const drawH = Math.max(1, Math.floor(vb.h * scale));

  svgNode.style.width = `${drawW}px`;
  svgNode.style.height = `${drawH}px`;
}

export function drawFretboardSvg(svg, options) {
  const {
    idPrefix,
    tuningKey,
    tuningMidis = null,
    capoFret = 0,
    accidentalMode,
    activeStrings,
    leftHanded,
    minFret,
    maxFret,
    vertical,
    markers = [],
    connector = null,
    highlightStrings = null,
    mutedStrings = null,
    boxHighlight = null,
    onFretClick = null,
    onStringLabelClick = null,
    viewBoxTarget = null,
  } = options;

  svg.innerHTML = '';
  const baseMidis = Array.isArray(tuningMidis) && tuningMidis.length > 0 ? tuningMidis : (TUNINGS[tuningKey] || TUNINGS.standard).midis;
  const effectiveMidis = capoFret > 0 ? baseMidis.map((m) => m + capoFret) : baseMidis;
  const totalStrings = baseMidis.length;
  const frets = [];
  for (let f = minFret; f <= maxFret; f++) frets.push(f);

  const { gradId, filterId } = appendSvgDefs(svg, idPrefix, vertical);
  const activeSet = highlightStrings || new Set(activeStrings);
  const mutedSet = mutedStrings || new Set();
  const isCustomHighlight = Boolean(highlightStrings);

  if (vertical) {
    const LEFT_GUTTER = 44;
    const RIGHT_PAD = 12;
    const TOP_GUTTER = 28;
    const BOTTOM_PAD = 12;
    const STRING_GAP = 54;
    const FRET_H = 66;

    const neckW = totalStrings * STRING_GAP;
    const neckH = frets.length * FRET_H;
    const totalW = LEFT_GUTTER + neckW + RIGHT_PAD;
    const totalH = TOP_GUTTER + neckH + BOTTOM_PAD;
    const boardLeft = LEFT_GUTTER;
    const boardTop = TOP_GUTTER;

    if (viewBoxTarget) {
      viewBoxTarget.w = totalW;
      viewBoxTarget.h = totalH;
    }
    svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

    const stringCol = (s) => (leftHanded ? totalStrings - 1 - s : s);
    const stringX = (s) => boardLeft + (stringCol(s) + 0.5) * STRING_GAP;
    const fretRow = (fret) => {
      const row = fret - minFret;
      const y = boardTop + row * FRET_H;
      return { y, cy: y + FRET_H / 2, bottom: y + FRET_H };
    };

    const hasOpen = minFret === 0;
    if (frets.length > (hasOpen ? 1 : 0)) {
      const woodTop = hasOpen ? boardTop + FRET_H : boardTop;
      const woodH = hasOpen ? neckH - FRET_H : neckH;
      svg.append(
        svgEl('rect', {
          x: boardLeft,
          y: woodTop,
          width: neckW,
          height: woodH,
          rx: 5,
          fill: `url(#${gradId})`,
          stroke: '#160d0b',
          'stroke-width': 1.5,
        })
      );
    }

    if (boxHighlight) {
      const bMin = Math.max(minFret, boxHighlight.minFret);
      const bMax = Math.min(maxFret, boxHighlight.maxFret);
      if (bMin <= bMax) {
        const topY = fretRow(bMin).y;
        const botY = fretRow(bMax).bottom;
        svg.append(
          svgEl('rect', {
            x: boardLeft - 2,
            y: topY,
            width: neckW + 4,
            height: botY - topY,
            rx: 6,
            fill: 'rgba(37, 92, 193, 0.2)',
            stroke: 'rgba(234, 170, 103, 0.55)',
            'stroke-width': 2,
          })
        );
      }
    }

    for (const fret of frets) {
      if (fret === 0) continue;
      const { cy } = fretRow(fret);
      if (SINGLE_INLAYS.has(fret)) {
        svg.append(svgEl('circle', { cx: boardLeft + neckW / 2, cy, r: 8, fill: 'var(--inlay-color)' }));
      }
    }

    if (!hasOpen) {
      svg.append(
        svgEl('line', {
          x1: boardLeft,
          y1: boardTop,
          x2: boardLeft + neckW,
          y2: boardTop,
          stroke: 'var(--fret-wire)',
          'stroke-width': 2.5,
          opacity: 0.7,
        })
      );
    }

    for (const fret of frets) {
      const { bottom } = fretRow(fret);
      if (fret === 0) {
        svg.append(
          svgEl('rect', {
            x: boardLeft,
            y: bottom - 4,
            width: neckW,
            height: 8,
            rx: 2,
            fill: 'var(--nut-color)',
          })
        );
      } else {
        svg.append(
          svgEl('line', {
            x1: boardLeft,
            y1: bottom,
            x2: boardLeft + neckW,
            y2: bottom,
            stroke: 'var(--fret-wire)',
            'stroke-width': 2.4,
          })
        );
      }
      if (capoFret > 0 && fret === capoFret) {
        const { y } = fretRow(fret);
        svg.append(
          svgEl('rect', {
            x: boardLeft - 4,
            y: y - 4,
            width: neckW + 8,
            height: 8,
            rx: 4,
            fill: '#EAAA67',
            stroke: '#0c1322',
            'stroke-width': 1.5,
          })
        );
      }
    }

    for (let s = 0; s < totalStrings; s++) {
      const x = stringX(s);
      const isMuted = mutedSet.has(s);
      const isActive = activeSet.has(s) && !isMuted;
      const thickness = 1.5 + ((totalStrings - 1 - s) / Math.max(1, totalStrings - 1)) * 2.4;
      const info = getStringInfo(effectiveMidis, s, accidentalMode);

      svg.append(
        svgEl('line', {
          x1: x,
          y1: boardTop,
          x2: x,
          y2: boardTop + neckH,
          stroke: isCustomHighlight && isActive ? 'var(--secondary)' : 'var(--string-color)',
          'stroke-width': thickness.toFixed(2),
          opacity: isActive ? 0.92 : 0.22,
        })
      );

      const labelNode = svgEl(
        'text',
        {
          x,
          y: TOP_GUTTER - 8,
          'text-anchor': 'middle',
          fill: isMuted ? '#e05a47' : (isCustomHighlight && isActive ? 'var(--secondary)' : isActive ? 'var(--accent)' : 'var(--text-muted)'),
          opacity: isMuted ? 0.85 : isActive ? 1 : 0.38,
          'font-size': '15',
          'font-weight': '800',
          filter: `url(#${filterId})`,
          style: onStringLabelClick ? 'cursor: pointer;' : '',
        },
        info.shortLabel
      );
      if (onStringLabelClick) {
        const hitLbl = svgEl('rect', {
          x: x - STRING_GAP / 2,
          y: 0,
          width: STRING_GAP,
          height: TOP_GUTTER,
          class: 'fret-hit',
        });
        hitLbl.addEventListener('click', () => onStringLabelClick(s));
        svg.append(labelNode, hitLbl);
      } else {
        svg.append(labelNode);
      }

      if (isMuted && hasOpen) {
        appendMutedMark(svg, x, fretRow(0).cy, 15);
      }
    }

    for (const fret of frets) {
      const { cy } = fretRow(fret);
      const isAccentFret = fret === 0 || SINGLE_INLAYS.has(fret);
      svg.append(
        svgEl(
          'text',
          {
            x: LEFT_GUTTER - 9,
            y: cy + 5,
            'text-anchor': 'end',
            fill: isAccentFret ? 'var(--secondary)' : 'var(--text-muted)',
            'font-size': fret === 0 ? '12' : '14',
            'font-weight': isAccentFret ? '800' : '600',
            filter: `url(#${filterId})`,
          },
          fret === 0 ? 'Open' : (capoFret > 0 && fret === capoFret ? `C${fret}` : String(fret))
        )
      );
    }

    if (onFretClick) {
      for (let s = 0; s < totalStrings; s++) {
        const cellX = boardLeft + stringCol(s) * STRING_GAP;
        for (const fret of frets) {
          if (capoFret > 0 && fret < capoFret) continue;
          const { y } = fretRow(fret);
          const hit = svgEl('rect', {
            x: cellX,
            y,
            width: STRING_GAP,
            height: FRET_H,
            class: 'fret-hit',
          });
          hit.addEventListener('click', () => onFretClick(s, fret));
          svg.append(hit);
        }
      }
    }

    if (
      connector &&
      connector.from.fret >= minFret &&
      connector.from.fret <= maxFret &&
      connector.to.fret >= minFret &&
      connector.to.fret <= maxFret
    ) {
      svg.append(
        svgEl('line', {
          x1: stringX(connector.from.stringIndex),
          y1: fretRow(connector.from.fret).cy,
          x2: stringX(connector.to.stringIndex),
          y2: fretRow(connector.to.fret).cy,
          stroke: connector.color || '#CC7044',
          'stroke-width': 4,
          'stroke-dasharray': '7 5',
          'stroke-linecap': 'round',
          opacity: 0.9,
          style: 'pointer-events: none;',
        })
      );
    }

    for (const marker of markers) {
      if (marker.fret < minFret || marker.fret > maxFret) continue;
      const cx = stringX(marker.stringIndex);
      const { cy } = fretRow(marker.fret);
      appendMarkerCircle(svg, cx, cy, 19 * (marker.radiusScale || 1), marker);
    }
  } else {
    const FRET_W = 58;
    const GUTTER_W = 34;
    const END_PAD = 12;
    const TOP_PAD = 15;
    const BOTTOM_PAD = 23;
    const STRING_GAP = 32;

    const neckH = (totalStrings - 1) * STRING_GAP;
    const neckW = frets.length * FRET_W;
    const totalW = GUTTER_W + neckW + END_PAD;
    const totalH = TOP_PAD + neckH + BOTTOM_PAD;

    const boardLeft = leftHanded ? END_PAD : GUTTER_W;
    const boardTop = TOP_PAD - 11;
    const boardH = neckH + 22;

    if (viewBoxTarget) {
      viewBoxTarget.w = totalW;
      viewBoxTarget.h = totalH;
    }
    svg.setAttribute('viewBox', `0 0 ${totalW} ${totalH}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

    const fretSlot = (fret) => {
      const idx = fret - minFret;
      const col = leftHanded ? frets.length - 1 - idx : idx;
      const x = boardLeft + col * FRET_W;
      return { x, cx: x + FRET_W / 2, right: x + FRET_W };
    };

    const stringY = (s) => TOP_PAD + (totalStrings - 1 - s) * STRING_GAP;

    const hasOpen = minFret === 0;
    if (frets.length > (hasOpen ? 1 : 0)) {
      const woodStartX = hasOpen
        ? (leftHanded ? boardLeft : boardLeft + FRET_W)
        : boardLeft;
      const woodWidth = hasOpen ? neckW - FRET_W : neckW;
      svg.append(
        svgEl('rect', {
          x: woodStartX,
          y: boardTop,
          width: woodWidth,
          height: boardH,
          rx: 4,
          fill: `url(#${gradId})`,
          stroke: '#160d0b',
          'stroke-width': 1.5,
        })
      );
    }

    if (boxHighlight) {
      const bMin = Math.max(minFret, boxHighlight.minFret);
      const bMax = Math.min(maxFret, boxHighlight.maxFret);
      if (bMin <= bMax) {
        const sA = fretSlot(bMin);
        const sB = fretSlot(bMax);
        const leftX = Math.min(sA.x, sB.x);
        const rightX = Math.max(sA.right, sB.right);
        svg.append(
          svgEl('rect', {
            x: leftX,
            y: boardTop - 2,
            width: rightX - leftX,
            height: boardH + 4,
            rx: 6,
            fill: 'rgba(37, 92, 193, 0.2)',
            stroke: 'rgba(234, 170, 103, 0.55)',
            'stroke-width': 2,
          })
        );
      }
    }

    for (const fret of frets) {
      if (fret === 0) continue;
      const { cx } = fretSlot(fret);
      if (SINGLE_INLAYS.has(fret)) {
        svg.append(svgEl('circle', { cx, cy: TOP_PAD + neckH / 2, r: 5.5, fill: 'var(--inlay-color)' }));
      } else if (DOUBLE_INLAYS.has(fret)) {
        svg.append(svgEl('circle', { cx, cy: TOP_PAD + neckH * 0.25, r: 5, fill: 'var(--inlay-color)' }));
        svg.append(svgEl('circle', { cx, cy: TOP_PAD + neckH * 0.75, r: 5, fill: 'var(--inlay-color)' }));
      }
    }

    for (const fret of frets) {
      const { x, right } = fretSlot(fret);
      const wireX = leftHanded ? x : right;

      if (fret === 0) {
        svg.append(
          svgEl('rect', {
            x: wireX - 3.5,
            y: boardTop,
            width: 7,
            height: boardH,
            rx: 1.5,
            fill: 'var(--nut-color)',
          })
        );
      } else {
        svg.append(
          svgEl('line', {
            x1: wireX,
            y1: boardTop,
            x2: wireX,
            y2: boardTop + boardH,
            stroke: 'var(--fret-wire)',
            'stroke-width': 2.2,
          })
        );
      }
      if (capoFret > 0 && fret === capoFret) {
        const capoX = leftHanded ? right - 4 : x - 4;
        svg.append(
          svgEl('rect', {
            x: capoX,
            y: boardTop - 3,
            width: 8,
            height: boardH + 6,
            rx: 4,
            fill: '#EAAA67',
            stroke: '#0c1322',
            'stroke-width': 1.5,
          })
        );
      }
    }

    if (!hasOpen) {
      const edgeX = leftHanded ? boardLeft + neckW : boardLeft;
      svg.append(
        svgEl('line', {
          x1: edgeX,
          y1: boardTop,
          x2: edgeX,
          y2: boardTop + boardH,
          stroke: 'var(--fret-wire)',
          'stroke-width': 2,
          opacity: 0.65,
        })
      );
    }

    const labelX = leftHanded ? boardLeft + neckW + 17 : GUTTER_W - 17;
    for (let s = 0; s < totalStrings; s++) {
      const y = stringY(s);
      const isMuted = mutedSet.has(s);
      const isActive = activeSet.has(s) && !isMuted;
      const thickness = 1.3 + ((totalStrings - 1 - s) / Math.max(1, totalStrings - 1)) * 2.1;
      const info = getStringInfo(effectiveMidis, s, accidentalMode);

      svg.append(
        svgEl('line', {
          x1: boardLeft,
          y1: y,
          x2: boardLeft + neckW,
          y2: y,
          stroke: isCustomHighlight && isActive ? 'var(--secondary)' : 'var(--string-color)',
          'stroke-width': thickness.toFixed(2),
          opacity: isActive ? 0.92 : 0.22,
        })
      );

      const labelNode = svgEl(
        'text',
        {
          x: labelX,
          y: y + 4.5,
          'text-anchor': 'middle',
          fill: isMuted ? '#e05a47' : (isCustomHighlight && isActive ? 'var(--secondary)' : isActive ? 'var(--accent)' : 'var(--text-muted)'),
          opacity: isMuted ? 0.85 : isActive ? 1 : 0.38,
          'font-size': '13',
          'font-weight': '800',
          filter: `url(#${filterId})`,
          style: onStringLabelClick ? 'cursor: pointer;' : '',
        },
        info.shortLabel
      );

      if (onStringLabelClick) {
        const hitLbl = svgEl('rect', {
          x: leftHanded ? boardLeft + neckW : 0,
          y: y - STRING_GAP / 2,
          width: GUTTER_W,
          height: STRING_GAP,
          class: 'fret-hit',
        });
        hitLbl.addEventListener('click', () => onStringLabelClick(s));
        svg.append(labelNode, hitLbl);
      } else {
        svg.append(labelNode);
      }

      if (isMuted && hasOpen) {
        appendMutedMark(svg, fretSlot(0).cx, y, 12);
      }
    }

    for (const fret of frets) {
      const { cx } = fretSlot(fret);
      const isMarkerFret = fret === 0 || SINGLE_INLAYS.has(fret) || DOUBLE_INLAYS.has(fret);
      svg.append(
        svgEl(
          'text',
          {
            x: cx,
            y: TOP_PAD + neckH + 19,
            'text-anchor': 'middle',
            fill: isMarkerFret ? 'var(--secondary)' : 'var(--text-muted)',
            'font-size': '11.5',
            'font-weight': isMarkerFret ? '800' : '600',
            filter: `url(#${filterId})`,
          },
          fret === 0 ? 'Open' : (capoFret > 0 && fret === capoFret ? `C${fret}` : String(fret))
        )
      );
    }

    if (onFretClick) {
      for (let s = 0; s < totalStrings; s++) {
        const y = stringY(s);
        for (const fret of frets) {
          const { x } = fretSlot(fret);
          const hit = svgEl('rect', {
            x,
            y: y - STRING_GAP / 2,
            width: FRET_W,
            height: STRING_GAP,
            class: 'fret-hit',
          });
          hit.addEventListener('click', () => onFretClick(s, fret));
          svg.append(hit);
        }
      }
    }

    if (
      connector &&
      connector.from.fret >= minFret &&
      connector.from.fret <= maxFret &&
      connector.to.fret >= minFret &&
      connector.to.fret <= maxFret
    ) {
      svg.append(
        svgEl('line', {
          x1: fretSlot(connector.from.fret).cx,
          y1: stringY(connector.from.stringIndex),
          x2: fretSlot(connector.to.fret).cx,
          y2: stringY(connector.to.stringIndex),
          stroke: connector.color || '#CC7044',
          'stroke-width': 3.5,
          'stroke-dasharray': '6 4',
          'stroke-linecap': 'round',
          opacity: 0.92,
          style: 'pointer-events: none;',
        })
      );
    }

    for (const marker of markers) {
      if (marker.fret < minFret || marker.fret > maxFret) continue;
      const { cx } = fretSlot(marker.fret);
      const cy = stringY(marker.stringIndex);
      appendMarkerCircle(svg, cx, cy, 13.5 * (marker.radiusScale || 1), marker);
    }
  }
}
