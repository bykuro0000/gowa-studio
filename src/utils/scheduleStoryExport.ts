export interface ScheduleStorySession {
  time: string;
  subjectName: string;
  teacherName?: string;
  teacherCode?: string;
  classCode?: string;
  branchName?: string;
  dayName?: string;
  dateLabel?: string;
  duration?: string;
}

export interface ScheduleStoryOptions {
  mode: 'class' | 'teacher';
  branchName: string;
  pekanNumber: number | string;
  dayLabel?: string;
  classCode?: string;
  jenjang?: string;
  teacherName?: string;
  teacherCode?: string;
  sessions: ScheduleStorySession[];
  filename?: string;
}

export interface ClassGroupBroadcastDay {
  dayName: string;
  dateLabel: string;
  sessions: Array<{
    time: string;
    subjectName: string;
    teacherName: string;
  }>;
}

export interface ClassGroupBroadcastParams {
  classCode: string;
  branchName: string;
  pekanNumber: number | string;
  days: ClassGroupBroadcastDay[];
}

export interface TeacherDayBroadcastSession {
  classCode: string;
  branchName: string;
  time: string;
  subjectName: string;
}

export interface TeacherDayBroadcastParams {
  teacherName: string;
  teacherCode: string;
  branchName: string;
  pekanNumber: number | string;
  dayName: string;
  dateLabel: string;
  sessions: TeacherDayBroadcastSession[];
}

export interface TeacherWeekBroadcastDay {
  dayName: string;
  dateLabel: string;
  sessions: TeacherDayBroadcastSession[];
}

export interface TeacherWeekBroadcastParams {
  teacherName: string;
  teacherCode: string;
  branchName: string;
  pekanNumber: number | string;
  days: TeacherWeekBroadcastDay[];
}

export function buildClassGroupBroadcast(params: ClassGroupBroadcastParams): string {
  const { classCode, branchName, pekanNumber, days } = params;
  const cleanBranch = branchName?.trim() || 'GoWa Studio';
  const cleanClass = classCode?.trim() || '-';
  const lines: string[] = [
    'Halo Bapak/Ibu & Peserta,',
    `Berikut kami sampaikan jadwal kelas *${cleanClass}* (${cleanBranch}) untuk *Pekan ${pekanNumber}*:`,
    '',
  ];

  const activeDays = days.filter((d) => d.sessions.length > 0);
  if (activeDays.length === 0) {
    lines.push('_(Belum ada jadwal pada rentang yang dipilih)_', '');
  } else {
    for (const day of activeDays) {
      const cleanDay = day.dayName?.trim() || 'Hari';
      const cleanDate = day.dateLabel?.trim() || '';
      const dayHeader = cleanDate ? `🗓️ *${cleanDay}, ${cleanDate}*` : `🗓️ *${cleanDay}*`;
      lines.push(dayHeader);
      for (const s of day.sessions) {
        const cleanTeacher = s.teacherName?.trim();
        const teacherPart = cleanTeacher && cleanTeacher !== '-' ? ` (${cleanTeacher})` : '';
        lines.push(`⏰ ${s.time?.trim() || '-'} — ${s.subjectName?.trim() || '-'}${teacherPart}`);
      }
      lines.push('');
    }
  }

  lines.push(
    'ℹ️ Jika berhalangan hadir, mohon konfirmasi ke koordinator/admin.',
    'Terima kasih atas perhatiannya.',
    '',
    cleanBranch
  );

  return lines.join('\n');
}

export function buildTeacherDayBroadcast(params: TeacherDayBroadcastParams): string {
  const { teacherName, teacherCode, branchName, pekanNumber, dayName, dateLabel, sessions } = params;
  const cleanTeacherCode = teacherCode?.trim() || '';
  const cleanTeacherName = teacherName?.trim() || '';
  const showCode = Boolean(
    cleanTeacherCode &&
      cleanTeacherName &&
      cleanTeacherName.toUpperCase() !== cleanTeacherCode.toUpperCase()
  );
  const teacherDisplayName = cleanTeacherName || cleanTeacherCode || '-';
  const teacherGreeting = showCode
    ? `*${teacherDisplayName}* (${cleanTeacherCode})`
    : `*${teacherDisplayName}*`;

  const cleanDayName = dayName?.trim() || 'Hari Ini';
  const cleanDateLabel = dateLabel?.trim() || '';
  const dayHeader = cleanDateLabel
    ? `🗓️ *${cleanDayName}, ${cleanDateLabel}* (Pekan ${pekanNumber})`
    : `🗓️ *${cleanDayName}* (Pekan ${pekanNumber})`;

  const lines: string[] = [
    `Halo ${teacherGreeting},`,
    'Berikut jadwal mengajar Bapak/Ibu untuk hari ini:',
    '',
    dayHeader,
    '',
  ];

  if (sessions.length === 0) {
    lines.push('_(Tidak ada jadwal mengajar pada hari ini)_');
  } else {
    sessions.forEach((s, idx) => {
      const cleanBranch = s.branchName?.trim();
      const branchPart = cleanBranch ? ` (${cleanBranch})` : '';
      lines.push(`🚪 Kelas: *${s.classCode?.trim() || '-'}*${branchPart}`);
      lines.push(`⏰ ${s.time?.trim() || '-'} — ${s.subjectName?.trim() || '-'}`);
      if (idx < sessions.length - 1) {
        lines.push('');
      }
    });
  }

  const cleanBranch = branchName?.trim() || 'GoWa Studio';

  lines.push(
    '',
    'ℹ️ Mohon konfirmasi ke admin jika ada kendala atau perubahan jadwal.',
    'Selamat bertugas dan terima kasih.',
    '',
    cleanBranch
  );

  return lines.join('\n');
}

export function buildTeacherWeekBroadcast(params: TeacherWeekBroadcastParams): string {
  const { teacherName, teacherCode, branchName, pekanNumber, days } = params;
  const cleanTeacherCode = teacherCode?.trim() || '';
  const cleanTeacherName = teacherName?.trim() || '';
  const showCode = Boolean(
    cleanTeacherCode &&
      cleanTeacherName &&
      cleanTeacherName.toUpperCase() !== cleanTeacherCode.toUpperCase()
  );
  const teacherDisplayName = cleanTeacherName || cleanTeacherCode || '-';
  const teacherGreeting = showCode
    ? `*${teacherDisplayName}* (${cleanTeacherCode})`
    : `*${teacherDisplayName}*`;

  const cleanBranch = branchName?.trim() || 'GoWa Studio';

  const lines: string[] = [
    `Halo ${teacherGreeting},`,
    `Berikut jadwal mengajar Bapak/Ibu untuk *Pekan ${pekanNumber}* (${cleanBranch}):`,
    '',
  ];

  const activeDays = days.filter((d) => d.sessions.length > 0);
  if (activeDays.length === 0) {
    lines.push('_(Tidak ada jadwal mengajar pada pekan ini)_');
  } else {
    activeDays.forEach((day, dayIdx) => {
      const cleanDay = day.dayName?.trim() || 'Hari';
      const cleanDate = day.dateLabel?.trim() || '';
      const dayHeader = cleanDate ? `🗓️ *${cleanDay}, ${cleanDate}*` : `🗓️ *${cleanDay}*`;
      lines.push(dayHeader);
      day.sessions.forEach((s) => {
        const cleanSessBranch = s.branchName?.trim();
        const branchPart = cleanSessBranch ? ` (${cleanSessBranch})` : '';
        lines.push(`🚪 Kelas: *${s.classCode?.trim() || '-'}*${branchPart}`);
        lines.push(`⏰ ${s.time?.trim() || '-'} — ${s.subjectName?.trim() || '-'}`);
      });
      if (dayIdx < activeDays.length - 1) {
        lines.push('');
      }
    });
  }

  lines.push(
    '',
    'ℹ️ Mohon konfirmasi ke admin jika ada kendala atau perubahan jadwal.',
    'Selamat bertugas dan terima kasih.',
    '',
    cleanBranch
  );

  return lines.join('\n');
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const str = String(text ?? '');
  if (ctx.measureText(str).width <= maxWidth) return str;
  let clipped = str;
  while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}…`;
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'jadwal'
  );
}

export interface RenderedScheduleStoryPng {
  blob: Blob;
  dataUrl: string;
  filename: string;
}

export async function renderScheduleStoryPng(
  options: ScheduleStoryOptions
): Promise<RenderedScheduleStoryPng> {
  const WIDTH = 1080;
  const HEIGHT = 1920;
  const PADDING_X = 64;
  const CONTENT_W = WIDTH - PADDING_X * 2;

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context tidak tersedia.');
  }

  // 1. Background (warm clean off-white)
  ctx.fillStyle = '#FAF9F6';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);

  // 2. Header dark navy block (safe area for WA story header)
  const HEADER_H = 370;
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, WIDTH, HEADER_H);

  // Subtle decorative accents in header
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
  ctx.beginPath();
  ctx.arc(WIDTH - 80, 60, 240, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Emerald accent bar at bottom of header
  ctx.fillStyle = '#10B981';
  ctx.fillRect(0, HEADER_H - 8, WIDTH, 8);

  // Header content starts safely below WA story top status area (Y = 96)
  const badgeY = 96;
  const badgeH = 48;

  // Badge 1: Branch / Location
  const cleanBranch = options.branchName?.trim() || 'GoWa Studio';
  const badge1Text = cleanBranch.toUpperCase();
  ctx.font = '700 24px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const badge1TextW = ctx.measureText(badge1Text).width;
  const badge1W = Math.min(badge1TextW + 40, CONTENT_W);
  drawRoundedRect(ctx, PADDING_X, badgeY, badge1W, badgeH, 24);
  ctx.fillStyle = '#065F46';
  ctx.fill();

  ctx.fillStyle = '#A7F3D0';
  ctx.textBaseline = 'middle';
  ctx.fillText(truncateText(ctx, badge1Text, badge1W - 28), PADDING_X + 20, badgeY + badgeH / 2);

  // Badge 2: Mode Tag
  const modeLabel = options.mode === 'class' ? 'JADWAL BELAJAR KELAS' : 'JADWAL MENGAJAR GURU';
  ctx.font = '700 21px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const modeTextW = ctx.measureText(modeLabel).width;
  const modeBadgeW = modeTextW + 36;
  const modeBadgeX = PADDING_X + badge1W + 16;
  if (modeBadgeX + modeBadgeW <= PADDING_X + CONTENT_W) {
    drawRoundedRect(ctx, modeBadgeX, badgeY, modeBadgeW, badgeH, 24);
    ctx.fillStyle = '#1E293B';
    ctx.fill();

    ctx.fillStyle = '#94A3B8';
    ctx.fillText(modeLabel, modeBadgeX + 18, badgeY + badgeH / 2);
  }

  // Main Title (dynamic font size to prevent clipping long teacher/class names)
  const cleanTeacherName = options.teacherName?.trim() || '';
  const cleanTeacherCode = options.teacherCode?.trim() || '';
  const rawTitle =
    options.mode === 'class'
      ? `Kelas ${options.classCode?.trim() || '-'}`
      : cleanTeacherName || cleanTeacherCode || 'Guru';

  let titleFontSize = 54;
  ctx.font = `800 ${titleFontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  while (titleFontSize > 34 && ctx.measureText(rawTitle).width > CONTENT_W) {
    titleFontSize -= 4;
    ctx.font = `800 ${titleFontSize}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(truncateText(ctx, rawTitle, CONTENT_W), PADDING_X, 222);

  // Subtitle
  const subParts: string[] = [`Pekan ${options.pekanNumber}`];
  const cleanDayLabel = options.dayLabel?.trim() || '';
  if (cleanDayLabel) subParts.push(cleanDayLabel);
  if (options.mode === 'class' && options.jenjang?.trim()) subParts.push(`Jenjang: ${options.jenjang.trim()}`);
  if (
    options.mode === 'teacher' &&
    cleanTeacherCode &&
    (!cleanTeacherName || cleanTeacherName.toUpperCase() !== cleanTeacherCode.toUpperCase())
  ) {
    subParts.push(`Kode: ${cleanTeacherCode}`);
  }
  const subtitle = subParts.join('  •  ');

  ctx.font = '500 27px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = '#CBD5E1';
  ctx.fillText(truncateText(ctx, subtitle, CONTENT_W), PADDING_X, 278);

  // Header bottom counter summary
  ctx.font = '600 22px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = '#34D399';
  const sessionCountLabel = options.mode === 'teacher' ? 'Sesi Mengajar' : 'Sesi Belajar';
  const sessionCountText = `${options.sessions.length} ${sessionCountLabel}`;
  ctx.fillText(sessionCountText, PADDING_X, 326);

  // 3. Footer area (safe area above WA story reply bar)
  const FOOTER_LINE_Y = HEIGHT - 150;
  const FOOTER_TEXT_Y = HEIGHT - 92;

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(PADDING_X, FOOTER_LINE_Y);
  ctx.lineTo(WIDTH - PADDING_X, FOOTER_LINE_Y);
  ctx.stroke();

  ctx.font = '600 26px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText(`GoWa Studio • ${cleanBranch}`, PADDING_X, FOOTER_TEXT_Y);

  ctx.font = '500 22px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.fillStyle = '#94A3B8';
  ctx.textAlign = 'right';
  ctx.fillText('Story WA • 9:16', WIDTH - PADDING_X, FOOTER_TEXT_Y);
  ctx.textAlign = 'left';

  // 4. Session Cards Area
  const LIST_TOP = HEADER_H + 34;
  const LIST_BOTTOM = FOOTER_LINE_Y - 24;
  const AVAILABLE_H = LIST_BOTTOM - LIST_TOP;

  const sessions = options.sessions;
  if (sessions.length === 0) {
    const cardY = LIST_TOP + 40;
    const cardH = 260;

    ctx.save();
    drawRoundedRect(ctx, PADDING_X, cardY, CONTENT_W, cardH, 20);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.clip();

    // Left accent bar
    ctx.fillStyle = '#059669';
    ctx.fillRect(PADDING_X, cardY, 12, cardH);
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.font = '700 32px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = '#1E293B';
    const emptyTitle =
      options.mode === 'teacher' ? 'Tidak Ada Jadwal Mengajar' : 'Tidak Ada Jadwal Belajar';
    ctx.fillText(emptyTitle, WIDTH / 2, cardY + 92);

    ctx.font = '500 24px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = '#64748B';
    const emptySub =
      options.mode === 'teacher'
        ? 'Tidak ada sesi mengajar yang terjadwal pada rentang ini.'
        : 'Tidak ada sesi belajar yang terjadwal pada rentang ini.';
    ctx.fillText(emptySub, WIDTH / 2, cardY + 142);

    ctx.font = '600 22px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    ctx.fillStyle = '#059669';
    ctx.fillText(options.dayLabel ? options.dayLabel : `Pekan ${options.pekanNumber}`, WIDTH / 2, cardY + 196);
    ctx.textAlign = 'left';
  } else {
    // Adaptive sizing to comfortably display all sessions without clipping
    const MAX_FIT_SESSIONS = 10;
    const hasOverflow = sessions.length > MAX_FIT_SESSIONS;
    const renderCount = hasOverflow ? 9 : sessions.length;
    const remainingCount = sessions.length - renderCount;

    let cardH: number;
    let cardGap: number;

    if (renderCount <= 1) {
      cardH = 200;
      cardGap = 0;
    } else if (renderCount <= 2) {
      cardH = 190;
      cardGap = 24;
    } else if (renderCount <= 3) {
      cardH = 180;
      cardGap = 22;
    } else if (renderCount <= 4) {
      cardH = 168;
      cardGap = 20;
    } else if (renderCount <= 5) {
      cardH = 156;
      cardGap = 18;
    } else if (renderCount <= 6) {
      cardH = 146;
      cardGap = 16;
    } else if (renderCount <= 7) {
      cardH = 138;
      cardGap = 14;
    } else if (renderCount <= 8) {
      cardH = 130;
      cardGap = 13;
    } else if (renderCount <= 9) {
      cardH = 122;
      cardGap = 12;
    } else {
      cardH = 114;
      cardGap = 10;
    }

    let yTimeOffset: number;
    let yPrimaryOffset: number;
    let ySecondaryOffset: number;
    let fontTime: string;
    let fontMeta: string;
    let fontPrimary: string;
    let fontSecondary: string;
    let cardRadius: number;

    if (cardH >= 170) {
      // Large cards (1 - 3 sessions)
      fontTime = '700 26px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      fontMeta = '600 23px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      fontPrimary = '700 32px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      fontSecondary = '500 24px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      yTimeOffset = 38;
      yPrimaryOffset = 86;
      ySecondaryOffset = 134;
      cardRadius = 20;
    } else if (cardH >= 140) {
      // Medium cards (4 - 6 sessions)
      fontTime = '700 23px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      fontMeta = '600 22px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      fontPrimary = '700 28px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      fontSecondary = '500 22px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      yTimeOffset = 34;
      yPrimaryOffset = 76;
      ySecondaryOffset = 116;
      cardRadius = 18;
    } else if (cardH >= 120) {
      // Compact cards (7 - 9 sessions)
      fontTime = '700 21px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      fontMeta = '600 20px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      fontPrimary = '700 25px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      fontSecondary = '500 20px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      yTimeOffset = 30;
      yPrimaryOffset = 66;
      ySecondaryOffset = 100;
      cardRadius = 16;
    } else {
      // Very compact cards (10 sessions)
      fontTime = '700 19px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      fontMeta = '600 18px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      fontPrimary = '700 23px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      fontSecondary = '500 18px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      yTimeOffset = 26;
      yPrimaryOffset = 58;
      ySecondaryOffset = 88;
      cardRadius = 14;
    }

    let currentY = LIST_TOP;
    for (let i = 0; i < renderCount; i++) {
      const s = sessions[i];

      // Card container
      ctx.save();
      drawRoundedRect(ctx, PADDING_X, currentY, CONTENT_W, cardH, cardRadius);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.clip();

      // Left emerald accent stripe (clipped cleanly to card rounded corners)
      ctx.fillStyle = '#059669';
      ctx.fillRect(PADDING_X, currentY, 12, cardH);
      ctx.restore();

      const innerX = PADDING_X + 32;
      const innerW = CONTENT_W - 56;

      const yTime = currentY + yTimeOffset;
      const yPrimary = currentY + yPrimaryOffset;
      const ySecondary = currentY + ySecondaryOffset;

      // Top row: Time + Meta (Day/Duration)
      ctx.font = fontTime;
      ctx.fillStyle = '#059669';
      const cleanTime = s.time?.trim() || '-';
      const timeLabel = truncateText(ctx, `⏰ ${cleanTime}`, innerW * 0.52);
      ctx.fillText(timeLabel, innerX, yTime);

      const cleanDay = s.dayName?.trim();
      const cleanDuration = s.duration?.trim();
      const rightMeta =
        options.mode === 'class'
          ? [cleanDay, cleanDuration].filter(Boolean).join('  •  ')
          : [cleanDuration, cleanDay].filter(Boolean).join('  •  ');
      if (rightMeta) {
        ctx.font = fontMeta;
        ctx.fillStyle = '#64748B';
        ctx.textAlign = 'right';
        ctx.fillText(truncateText(ctx, rightMeta, innerW * 0.46), PADDING_X + CONTENT_W - 24, yTime);
        ctx.textAlign = 'left';
      }

      // Middle row: Subject or Class
      const cleanClassCode = s.classCode?.trim() || '-';
      const cleanSessionBranch = s.branchName?.trim();
      const primaryLine =
        options.mode === 'class'
          ? s.subjectName?.trim() || '-'
          : `🚪 Kelas ${cleanClassCode}${cleanSessionBranch ? ` • ${cleanSessionBranch}` : ''}`;
      ctx.font = fontPrimary;
      ctx.fillStyle = '#0F172A';
      ctx.fillText(truncateText(ctx, primaryLine, innerW), innerX, yPrimary);

      // Bottom row: Teacher or Subject
      const cleanSessTeacherName = s.teacherName?.trim() || '';
      const cleanSessTeacherCode = s.teacherCode?.trim() || '';
      const showTeacherCode =
        Boolean(
          cleanSessTeacherCode &&
            cleanSessTeacherName &&
            cleanSessTeacherName.toUpperCase() !== cleanSessTeacherCode.toUpperCase()
        );
      const sessTeacherDisplay = cleanSessTeacherName || cleanSessTeacherCode || '-';
      const secondaryLine =
        options.mode === 'class'
          ? `👤 Pengajar: ${sessTeacherDisplay}${showTeacherCode ? ` (${cleanSessTeacherCode})` : ''}`
          : `📘 Mapel: ${s.subjectName?.trim() || '-'}`;
      ctx.font = fontSecondary;
      ctx.fillStyle = '#475569';
      ctx.fillText(truncateText(ctx, secondaryLine, innerW), innerX, ySecondary);

      currentY += cardH + cardGap;
    }

    if (hasOverflow) {
      const overflowH = 64;
      drawRoundedRect(ctx, PADDING_X, currentY, CONTENT_W, overflowH, 16);
      ctx.fillStyle = '#F1F5F9';
      ctx.fill();
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.font = '600 23px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.fillStyle = '#475569';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`+ ${remainingCount} sesi lainnya tidak ditampilkan`, WIDTH / 2, currentY + overflowH / 2);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }
  }

  // 5. Export to PNG Blob & Trigger Download
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) {
        resolve(b);
      } else {
        try {
          const dataUrl = canvas.toDataURL('image/png');
          const binStr = atob(dataUrl.split(',')[1]);
          const len = binStr.length;
          const arr = new Uint8Array(len);
          for (let i = 0; i < len; i++) {
            arr[i] = binStr.charCodeAt(i);
          }
          resolve(new Blob([arr], { type: 'image/png' }));
        } catch (e) {
          reject(
            new Error(
              'Gagal membuat file PNG dari canvas: ' +
                (e instanceof Error ? e.message : String(e))
            )
          );
        }
      }
    }, 'image/png');
  });

  const targetSlug =
    options.mode === 'class'
      ? slugify(options.classCode?.trim() || 'kelas')
      : slugify(cleanTeacherCode || cleanTeacherName || 'guru');
  const daySlug = cleanDayLabel ? `-${slugify(cleanDayLabel)}` : '';
  const pekanSlug = slugify(String(options.pekanNumber || '1'));
  const downloadName =
    options.filename ||
    `jadwal-${options.mode}-${targetSlug}-pekan-${pekanSlug}${daySlug}.png`;

  const dataUrl = canvas.toDataURL('image/png');
  return { blob, dataUrl, filename: downloadName };
}

export async function exportScheduleStoryPng(options: ScheduleStoryOptions): Promise<void> {
  const { blob, filename } = await renderScheduleStoryPng(options);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
