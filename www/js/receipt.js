/* Receipt renderer: draws a trilingual A5 receipt on a canvas (browser text shaping handles
   Devanagari and Kannada correctly), then exports JPEG / PDF. */
window.Receipt = (function () {
  "use strict";
  var W = 1240,
    H = Math.round((1240 * 210) / 148); // A5 ratio
  var SERIF = '"Noto Serif Devanagari","Noto Serif Kannada","Noto Serif",serif';
  var SANS =
    '"Noto Sans Devanagari","Noto Sans Kannada","Noto Sans",sans-serif';
  var INK = "#3A2312",
    MUTED = "#7B6450",
    BRAND = "#A9501E",
    LINE = "#DCC8A6",
    PAPER = "#FBF4E6";

  var SAMPLE = "देणगी पावती ABC abc 123 ₹ ದೇಣಿಗೆ ರಸೀದಿ";

  function fontFamilies() {
    return [
      ["400", SANS],
      ["600", SANS],
      ["700", SANS],
      ["600", SERIF],
      ["700", SERIF],
    ];
  }

  function ensureFonts(extraText) {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    var text = SAMPLE + " " + (extraText || "");
    var jobs = [];
    fontFamilies().forEach(function (f) {
      f[1]
        .split(",")
        .slice(0, 2)
        .forEach(function (fam) {
          // the Devanagari and Kannada families
          jobs.push(
            document.fonts
              .load(f[0] + " 40px " + fam, text)
              .catch(function () {}),
          );
        });
    });
    return Promise.all(jobs)
      .then(function () {
        return document.fonts.ready;
      })
      .catch(function () {});
  }

  function font(weight, px, fam) {
    return weight + " " + px + "px " + fam;
  }

  /* Largest font size (<= startPx) at which `text` fits in maxW */
  function fit(ctx, text, weight, fam, startPx, minPx, maxW) {
    var px = startPx;
    ctx.font = font(weight, px, fam);
    while (px > minPx && ctx.measureText(text).width > maxW) {
      px -= 2;
      ctx.font = font(weight, px, fam);
    }
    return px;
  }

  function wrap(ctx, text, maxW) {
    var words = String(text).split(/\s+/),
      lines = [],
      cur = "";
    words.forEach(function (w) {
      var test = cur ? cur + " " + w : w;
      if (ctx.measureText(test).width <= maxW || !cur) cur = test;
      else {
        lines.push(cur);
        cur = w;
      }
    });
    if (cur) lines.push(cur);
    return lines;
  }

  function tri(obj, sep) {
    return [obj.mr, obj.kn, obj.en].join(sep || "  ·  ");
  }
  function triEnFirst(obj) {
    return [obj.en, obj.mr, obj.kn].join("  ·  ");
  }

  function draw(d, settings) {
    var R = window.RECEIPT_TEXT,
      C = window.Core;
    var canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    var ctx = canvas.getContext("2d");
    ctx.textBaseline = "alphabetic";

    /* paper + borders */
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = BRAND;
    ctx.lineWidth = 7;
    ctx.strokeRect(34, 34, W - 68, H - 68);
    ctx.strokeStyle = "#D98324";
    ctx.lineWidth = 2.5;
    ctx.strokeRect(50, 50, W - 100, H - 100);

    var cx = W / 2,
      left = 110,
      right = W - 110,
      innerW = right - left;
    ctx.textAlign = "center";
    var y = 128;

    /* invocation */
    ctx.fillStyle = BRAND;
    ctx.font = font(700, 36, SERIF);
    ctx.fillText(R.invocation, cx, y);
    y += 22;

    /* temple names in the three languages */
    var tn = settings.templeName,
      pl = settings.place;
    var lines = [
      { t: tn.mr + ", " + pl.mr, px: 64, w: 700 },
      { t: tn.kn + ", " + pl.kn, px: 52, w: 700 },
      { t: tn.en + ", " + pl.en, px: 46, w: 700 },
    ];
    lines.forEach(function (l, i) {
      y += i === 0 ? 70 : 62;
      ctx.fillStyle = i === 0 ? INK : i === 1 ? "#5A3519" : MUTED;
      var px = fit(ctx, l.t, l.w, SERIF, l.px, 30, innerW);
      ctx.font = font(l.w, px, SERIF);
      ctx.fillText(l.t, cx, y);
    });

    /* title pill */
    y += 52;
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    y += 24;
    var titleText = triEnFirst(R.title);
    var tpx = fit(ctx, titleText, 700, SANS, 34, 20, innerW - 60);
    ctx.font = font(700, tpx, SANS);
    var tw = ctx.measureText(titleText).width + 70,
      th = 74;
    ctx.fillStyle = BRAND;
    roundRect(ctx, cx - tw / 2, y, tw, th, 37);
    ctx.fill();
    ctx.fillStyle = "#FFF8EC";
    ctx.fillText(titleText, cx, y + th / 2 + tpx * 0.34);
    y += th + 52;

    /* receipt no + date (two columns) */
    ctx.textAlign = "left";
    var colW = innerW / 2 - 20;
    drawField(ctx, left, y, colW, triEnFirst(R.no), d.receiptNo, false);
    ctx.textAlign = "left";
    drawField(
      ctx,
      left + innerW / 2 + 20,
      y,
      colW,
      triEnFirst(R.date),
      C.fmtDate(d.date),
      false,
    );
    y += 128;

    /* donor name (as typed) */
    var donorMob = d.mobile
      ? "\u092E\u094B. / \u0CAE\u0CCA. / Mob: " + C.toAsciiDigits(d.mobile)
      : "";
    y = drawBlock(
      ctx,
      left,
      y,
      innerW,
      triEnFirst(R.donor),
      d.name,
      50,
      "name",
      donorMob,
    );

    /* type */
    var typeText;
    if (d.type === "other") typeText = d.otherType;
    else typeText = triEnFirst(R.types[d.type]);
    y = drawBlock(
      ctx,
      left,
      y,
      innerW,
      triEnFirst(R.type),
      typeText,
      42,
      "type",
    );

    /* amount box */
    ctx.fillStyle = "#F6E6CC";
    var boxY = y,
      boxH = 150;
    roundRect(ctx, left, boxY, innerW, boxH, 18);
    ctx.fill();
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 2;
    roundRect(ctx, left, boxY, innerW, boxH, 18);
    ctx.stroke();
    ctx.textAlign = "left";
    ctx.fillStyle = MUTED;
    var lpx = fit(
      ctx,
      triEnFirst(R.amount),
      400,
      SANS,
      25,
      16,
      innerW / 2 - 40,
    );
    ctx.font = font(400, lpx, SANS);
    ctx.fillText(triEnFirst(R.amount), left + 28, boxY + 48);
    var amtText = "₹ " + C.fmtAmount(d.amount) + "/-";
    ctx.textAlign = "right";
    ctx.fillStyle = BRAND;
    var apx = fit(ctx, amtText, 700, SERIF, 84, 40, innerW - 80);
    ctx.font = font(700, apx, SERIF);
    ctx.fillText(amtText, right - 30, boxY + boxH - 36);
    y = boxY + boxH + 44;

    /* amount in words (English only) */
    ctx.textAlign = "left";
    ctx.fillStyle = MUTED;
    var wl = triEnFirst(R.words);
    var wpx = fit(ctx, wl, 400, SANS, 25, 16, innerW);
    ctx.font = font(400, wpx, SANS);
    ctx.fillText(wl, left, y);
    y += 46;
    ctx.fillStyle = INK;
    ctx.font = font(600, 38, SANS);
    wrap(ctx, C.amountToWords(d.amount), innerW).forEach(function (ln) {
      ctx.fillText(ln, left, y);
      y += 54;
    });
    y += 14;

    /* payment mode */
    y = drawBlock(
      ctx,
      left,
      y,
      innerW,
      triEnFirst(R.mode),
      triEnFirst(R.modes[d.mode]),
      42,
      "mode",
    );

    /* contact line + thanks + signature */
    var footY = H - 330;
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(left, footY);
    ctx.lineTo(right, footY);
    ctx.stroke();
    ctx.textAlign = "left";
    ctx.fillStyle = MUTED;
    var ty = footY + 44;
    var contactLine = [
      settings.contact,
      settings.phone
        ? "\u092E\u094B. / \u0CAE\u0CCA. / Mob: " +
          C.toAsciiDigits(settings.phone)
        : "",
    ]
      .filter(Boolean)
      .join("  \u00B7  ");
    if (contactLine) {
      ctx.fillStyle = INK;
      var cpx = fit(ctx, contactLine, 600, SANS, 32, 20, innerW);
      ctx.font = font(600, cpx, SANS);
      ctx.fillText(contactLine, left, ty);
      ctx.fillStyle = MUTED;
      ty += cpx + 26;
    }
    [R.thanks.mr, R.thanks.kn, R.thanks.en].forEach(function (t) {
      var px = fit(ctx, t, 400, SANS, 27, 18, innerW * 0.62);
      ctx.font = font(400, px, SANS);
      wrap(ctx, t, innerW * 0.62).forEach(function (ln) {
        ctx.fillText(ln, left, ty);
        ty += px + 12;
      });
      ty += 6;
    });
    // signature line
    var sx1 = right - 360,
      sx2 = right - 10,
      sy = H - 190;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx1, sy);
    ctx.lineTo(sx2, sy);
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillStyle = MUTED;
    var sg = [R.sign.mr, R.sign.kn, R.sign.en];
    sg.forEach(function (t, i) {
      ctx.font = font(400, 22, SANS);
      ctx.fillText(t, (sx1 + sx2) / 2, sy + 34 + i * 30);
    });
    return canvas;
  }

  function drawField(ctx, x, y, maxW, label, value, big) {
    ctx.fillStyle = MUTED;
    var lpx = fit(ctx, label, 400, SANS, 24, 14, maxW);
    ctx.font = font(400, lpx, SANS);
    ctx.fillText(label, x, y);
    ctx.fillStyle = INK;
    var vpx = fit(ctx, value, 700, SANS, big ? 56 : 46, 24, maxW);
    ctx.font = font(700, vpx, SANS);
    ctx.fillText(value, x, y + 58);
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y + 82);
    ctx.lineTo(x + maxW, y + 82);
    ctx.stroke();
  }

  /* label + (wrapped) value block with underline; returns next y */
  function drawBlock(ctx, x, y, maxW, label, value, startPx, kind, rightText) {
    ctx.textAlign = "left";
    ctx.fillStyle = MUTED;
    var labelW = maxW;
    if (rightText) {
      /* e.g. donor mobile, shown at the right end of the label row */
      var rpx = fit(ctx, rightText, 600, SANS, 26, 16, maxW * 0.42);
      ctx.font = font(600, rpx, SANS);
      var rw = ctx.measureText(rightText).width;
      ctx.textAlign = "right";
      ctx.fillStyle = INK;
      ctx.fillText(rightText, x + maxW, y);
      ctx.textAlign = "left";
      ctx.fillStyle = MUTED;
      labelW = maxW - rw - 30;
    }
    var lpx = fit(ctx, label, 400, SANS, 24, 14, labelW);
    ctx.font = font(400, lpx, SANS);
    ctx.fillText(label, x, y);
    ctx.fillStyle = INK;
    var px = fit(ctx, value, 700, SANS, startPx, 30, maxW);
    ctx.font = font(700, px, SANS);
    var lines = wrap(ctx, value, maxW);
    var yy = y + 56;
    lines.slice(0, 3).forEach(function (ln, i) {
      ctx.fillText(ln, x, yy);
      if (i < Math.min(lines.length, 3) - 1) yy += px + 14;
    });
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, yy + 22);
    ctx.lineTo(x + maxW, yy + 22);
    ctx.stroke();
    return yy + 22 + 52;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }

  /* Public: returns Promise<{ jpeg: Uint8Array, pdf: Uint8Array, width, height }> */
  function render(d, settings) {
    return ensureFonts(
      d.name +
        " " +
        (d.otherType || "") +
        " " +
        settings.templeName.mr +
        settings.templeName.kn +
        settings.place.mr +
        settings.place.kn,
    ).then(function () {
      var canvas = draw(d, settings);
      var url = canvas.toDataURL("image/jpeg", 0.93);
      var jpeg = window.Core.base64ToBytes(url.split(",")[1]);
      var pdf = window.Core.jpegToPdf(jpeg, canvas.width, canvas.height);
      return {
        jpeg: jpeg,
        pdf: pdf,
        width: canvas.width,
        height: canvas.height,
        dataUrl: url,
      };
    });
  }

  return { render: render, ensureFonts: ensureFonts };
})();