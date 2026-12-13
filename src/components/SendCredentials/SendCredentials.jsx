import { useCallback, useEffect, useRef, useState } from 'react';
import styles from './SendCredentials.module.css';

const Icon = ({ size = 20, children }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

const BackIcon = () => (
  <Icon size={22}>
    <path d="M15 18l-6-6 6-6" />
  </Icon>
);

const SendIcon = () => (
  <Icon>
    <path d="M22 2L11 13" />
    <path d="M22 2l-7 20-4-9-9-4 20-7z" />
  </Icon>
);

const CheckIcon = () => (
  <Icon size={14}>
    <path d="M20 6L9 17l-5-5" />
  </Icon>
);

const IdIcon = () => (
  <Icon size={22}>
    <rect x="2" y="5" width="20" height="14" rx="2" />
    <circle cx="8" cy="12" r="2" />
    <path d="M13 10h5M13 14h3" />
  </Icon>
);

const PermitIcon = () => (
  <Icon size={22}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <path d="M14 2v6h6M8 13h8M8 17h5" />
  </Icon>
);

/* The only two documents the camera captures. `aspect` is width / height of the real document:
   a Philippine ID card is 85.6 × 54 mm (landscape); a business permit is an A4 sheet (portrait). */
const DOCUMENTS = [
  { type: 'Valid ID', field: 'validId', aspect: 85.6 / 54, hint: 'Place the front of your ID inside the frame', Icon: IdIcon },
  { type: 'Business Permit', field: 'businessPermit', aspect: 210 / 297, hint: 'Fit the whole permit inside the frame', Icon: PermitIcon },
];

const MAX_OUTPUT_SIDE = 1600; // keeps uploads small while text stays readable
const MIN_SHORT_SIDE = 300; // the server refuses smaller photos (server/utils/credentials.js)
const MAX_PICKED_BYTES = 25 * 1024 * 1024; // a picked photo is shrunk before sending; refuse absurd files

const UploadIcon = () => (
  <Icon size={18}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <path d="M17 8l-5-5-5 5M12 3v12" />
  </Icon>
);

const CameraIcon = () => (
  <Icon size={18}>
    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
    <circle cx="12" cy="13" r="4" />
  </Icon>
);

/* Decode a picked photo, upright (phones store rotation in EXIF; both paths below apply it). */
async function decodeImage(file) {
  if (window.createImageBitmap) {
    try {
      return await window.createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // Older browsers don't take options; fall back to an <img>.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* A picked photo → a canvas cropped to the document's shape (centered), at most MAX_OUTPUT_SIDE px.
   The crop matches what the camera frame does, so the server's shape check (ID landscape, permit
   portrait) passes. Throws an Error with a message the owner can act on. */
async function photoFileToCanvas(file, aspect) {
  if (!file.type.startsWith('image/')) throw new Error('Choose a photo (JPG or PNG).');
  if (file.size > MAX_PICKED_BYTES) throw new Error('That photo is too large. Choose a smaller one.');
  let image;
  try {
    image = await decodeImage(file);
  } catch {
    throw new Error('That photo can’t be opened here. Choose a JPG or PNG photo.');
  }
  const width = image.width || image.naturalWidth;
  const height = image.height || image.naturalHeight;

  let src = { x: 0, y: 0, width, height };
  if (width / height > aspect) src = { ...src, width: height * aspect, x: (width - height * aspect) / 2 };
  else src = { ...src, height: width / aspect, y: (height - width / aspect) / 2 };

  const scale = Math.min(1, MAX_OUTPUT_SIDE / Math.max(src.width, src.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(src.width * scale);
  canvas.height = Math.round(src.height * scale);
  if (Math.min(canvas.width, canvas.height) < MIN_SHORT_SIDE) {
    throw new Error('That photo is too small to read. Use a clearer, larger photo of the document.');
  }
  canvas.getContext('2d').drawImage(image, src.x, src.y, src.width, src.height, 0, 0, canvas.width, canvas.height);
  image.close?.();
  return canvas;
}

// Prefer the rear camera on phones (better for documents); laptops ignore this and use the webcam.
const CAMERA_CONSTRAINTS = {
  video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
  audio: false,
};

function cameraErrorMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera access was blocked. Allow camera access in your browser’s site settings, then try again.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found on this device.';
    case 'NotReadableError':
    case 'AbortError':
      return 'Your camera is being used by another app. Close it, then try again.';
    default:
      return 'The camera could not be started. Please try again.';
  }
}

const stopStream = (stream) => stream?.getTracks().forEach((track) => track.stop());

/* Map the on-screen frame to pixels in the camera image. The video is shown with
   `object-fit: cover`, so it is scaled up and centred; undo that to find the source rectangle. */
function frameToSourceRect(video, frame) {
  const view = video.getBoundingClientRect();
  const box = frame.getBoundingClientRect();
  const scale = Math.max(view.width / video.videoWidth, view.height / video.videoHeight);
  const offsetX = (view.width - video.videoWidth * scale) / 2;
  const offsetY = (view.height - video.videoHeight * scale) / 2;

  const x = Math.max(0, (box.left - view.left - offsetX) / scale);
  const y = Math.max(0, (box.top - view.top - offsetY) / scale);
  const width = Math.min(video.videoWidth - x, box.width / scale);
  const height = Math.min(video.videoHeight - y, box.height / scale);
  return { x, y, width, height };
}

/* Quick quality check on a small copy of the photo: average brightness and edge sharpness. */
function photoQualityWarning(canvas) {
  const size = 160;
  const small = document.createElement('canvas');
  small.width = size;
  small.height = Math.round((size * canvas.height) / canvas.width) || 1;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, small.width, small.height);
  const { data } = ctx.getImageData(0, 0, small.width, small.height);

  const w = small.width;
  const h = small.height;
  const gray = new Float32Array(w * h);
  let total = 0;
  for (let i = 0; i < w * h; i += 1) {
    gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    total += gray[i];
  }
  const brightness = total / (w * h);

  // Variance of the Laplacian: low values mean few sharp edges, i.e. blurry text.
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      const lap = gray[i - w] + gray[i + w] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
      sum += lap;
      sumSq += lap * lap;
      n += 1;
    }
  }
  const sharpness = n ? sumSq / n - (sum / n) ** 2 : 0;

  if (brightness < 45) return 'This photo looks too dark. Add more light and retake it.';
  if (brightness > 235) return 'This photo looks washed out. Avoid glare and retake it.';
  if (sharpness < 60) return 'This photo looks blurry. Hold steady and retake it so the text is readable.';
  return '';
}

/* How the photos are sent, in order of preference:
   - `uploadCredentials(documents)` prop: the app's own API call (saves them in the MySQL database);
   - `submitUrl` prop: POST as multipart/form-data (fields: validId, businessPermit);
   - neither: a mock handler simulates the upload so the screen works on its own. */
async function sendCredentials({ submitUrl, documents }) {
  if (!submitUrl) {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    return { ok: true, mock: true };
  }

  const body = new FormData();
  documents.forEach(({ field, file }) => body.append(field, file));

  const response = await fetch(submitUrl, { method: 'POST', body });
  if (!response.ok) throw new Error(`Upload failed (${response.status})`);
  return response.json().catch(() => ({ ok: true }));
}

const dataUrlToFile = async (dataUrl, name) => {
  const blob = await (await fetch(dataUrl)).blob();
  return new File([blob], name, { type: 'image/jpeg' });
};

export default function SendCredentials({
  onBack,
  onSend,
  onCapture,
  uploadCredentials,
  submitUrl,
  defaultDocumentType = DOCUMENTS[0].type,
  // The admin's reason, when the previous photos were rejected (GET /api/owners/me → credentialsReason).
  rejectionReason,
}) {
  const [activeType, setActiveType] = useState(
    DOCUMENTS.some((d) => d.type === defaultDocumentType) ? defaultDocumentType : DOCUMENTS[0].type);
  const [captures, setCaptures] = useState({}); // { [type]: { image, warning } }
  const [camera, setCamera] = useState({ status: 'requesting', message: '' });
  const [submission, setSubmission] = useState({ status: 'idle', message: '' });

  const videoRef = useRef(null);
  const takePhotoRef = useRef(null);
  const galleryRef = useRef(null);
  const frameRef = useRef(null);
  const streamRef = useRef(null);
  const requestIdRef = useRef(0); // ignores stale getUserMedia results (StrictMode, retries, unmount)

  const activeDoc = DOCUMENTS.find((d) => d.type === activeType);
  const activeCapture = captures[activeType];
  const capturedCount = DOCUMENTS.filter((d) => captures[d.type]).length;
  const allCaptured = capturedCount === DOCUMENTS.length;
  const isLive = camera.status === 'live';
  const isSending = submission.status === 'sending';
  const isLocked = isSending || submission.status === 'sent';

  const stopCamera = useCallback(() => {
    stopStream(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const startCamera = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    stopCamera();

    if (!navigator.mediaDevices?.getUserMedia) {
      setCamera({
        status: 'error',
        message: 'Live camera isn’t available here (it needs HTTPS or localhost). Take the photo with your phone’s camera, or choose one from your gallery.',
      });
      return;
    }

    setCamera({ status: 'requesting', message: '' });

    try {
      const stream = await navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS);
      if (requestId !== requestIdRef.current) {
        stopStream(stream); // a newer request or unmount happened while the prompt was open
        return;
      }

      streamRef.current = stream;
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        if (streamRef.current !== stream) return;
        setCamera({ status: 'error', message: 'The camera was disconnected. Reconnect it, then try again.' });
      });

      videoRef.current.srcObject = stream;
      setCamera({ status: 'live', message: '' });
    } catch (error) {
      if (requestId !== requestIdRef.current) return;
      setCamera({ status: 'error', message: cameraErrorMessage(error) });
    }
  }, [stopCamera]);

  useEffect(() => {
    startCamera();
    return () => {
      requestIdRef.current += 1;
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  // Capture only what is inside the frame, so the saved photo shows the document and nothing else.
  const captureSnapshot = () => {
    const video = videoRef.current;
    const frame = frameRef.current;
    if (camera.status !== 'live' || !video?.videoWidth || !frame) return;

    let src = frameToSourceRect(video, frame);
    if (!(src.width > 0 && src.height > 0)) {
      src = { x: 0, y: 0, width: video.videoWidth, height: video.videoHeight }; // layout not measurable
    }
    const scale = Math.min(1, MAX_OUTPUT_SIDE / Math.max(src.width, src.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(src.width * scale);
    canvas.height = Math.round(src.height * scale);
    canvas.getContext('2d').drawImage(
      video, src.x, src.y, src.width, src.height, 0, 0, canvas.width, canvas.height);
    saveCapture(canvas, 'camera');
  };

  /* Fallback without the live camera: a photo from the phone's camera app or gallery. */
  const onPhotoPicked = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // picking the same file again still fires a change
    if (!file || isLocked) return;
    try {
      saveCapture(await photoFileToCanvas(file, activeDoc.aspect), 'upload');
    } catch (error) {
      setSubmission({ status: 'error', message: error.message });
    }
  };

  // Keep a captured or picked photo (canvas) for the active document.
  const saveCapture = (canvas, source) => {
    const image = canvas.toDataURL('image/jpeg', 0.92);
    const warning = photoQualityWarning(canvas);
    const next = { ...captures, [activeType]: { image, warning, source } };

    setCaptures(next);
    setSubmission({ status: 'idle', message: '' });
    onCapture?.({ documentType: activeType, image });

    // Move straight on to the document that still needs a photo (if the current one looks fine).
    const missing = DOCUMENTS.find((d) => !next[d.type]);
    if (missing && !warning) setActiveType(missing.type);
  };

  const retake = (type) => {
    setCaptures(({ [type]: _removed, ...rest }) => rest);
    setActiveType(type);
    setSubmission({ status: 'idle', message: '' });
  };

  const onSubmitCredentials = async () => {
    if (submission.status === 'sending') return;
    if (!allCaptured) {
      const missing = DOCUMENTS.filter((d) => !captures[d.type]).map((d) => d.type);
      setSubmission({ status: 'error', message: `Capture your ${missing.join(' and ')} first.` });
      setActiveType(missing[0]);
      return;
    }

    setSubmission({ status: 'sending', message: '' });

    try {
      const stamp = Date.now();
      const documents = await Promise.all(DOCUMENTS.map(async (d) => ({
        documentType: d.type,
        field: d.field,
        file: await dataUrlToFile(captures[d.type].image, `${d.field}-${stamp}.jpg`),
      })));

      const result = uploadCredentials
        ? await uploadCredentials(documents)
        : await sendCredentials({ submitUrl, documents });

      setSubmission({ status: 'sent', message: 'Credentials sent for review.' });
      stopCamera();
      onSend?.({ documents, result });
    } catch (error) {
      setSubmission({
        status: 'error',
        message: error.message || 'We couldn’t send your credentials. Please try again.',
      });
    }
  };

  const badge = activeCapture
    ? { label: 'Photo captured', tone: styles.statusDotCaptured }
    : isLive
      ? { label: 'Camera on', tone: '' }
      : camera.status === 'requesting'
        ? { label: 'Starting camera…', tone: styles.statusDotPending }
        : { label: 'Camera off', tone: styles.statusDotOff };

  return (
    <main className={styles.screen}>
      <section className={styles.instructions}>
        <button type="button" className={styles.backButton} onClick={onBack} aria-label="Go back">
          <BackIcon />
        </button>

        <div className={styles.heading}>
          <h1 className={styles.title}>Send your credentials</h1>
          <p className={styles.description}>
            Take a photo of your valid ID and your business permit. Only the part inside the
            frame is saved, so keep the whole document in it and make sure the text is readable.
            You can also upload a photo you already have.
          </p>
        </div>

        {rejectionReason && (
          <div className={styles.rejection} role="alert">
            <strong>Your previous photos were not approved.</strong>
            <span>Reason from the admin: “{rejectionReason}”</span>
            <span>Take new photos of both documents and send them again.</span>
          </div>
        )}

        <ul className={styles.docList} aria-label="Required documents">
          {DOCUMENTS.map(({ type, Icon: DocIcon }) => {
            const capture = captures[type];
            const isActive = type === activeType;
            return (
              <li key={type}>
                <div className={`${styles.docCard} ${isActive ? styles.docCardActive : ''}`}>
                  <button
                    type="button"
                    className={styles.docSelect}
                    onClick={() => setActiveType(type)}
                    disabled={isLocked}
                    aria-pressed={isActive}
                    aria-label={`${type}: ${capture ? 'captured' : 'not captured yet'}`}
                  >
                    <span className={styles.docThumb}>
                      {capture ? <img src={capture.image} alt="" /> : <DocIcon />}
                    </span>
                    <span className={styles.docText}>
                      <span className={styles.docName}>{type}</span>
                      <span
                        className={`${styles.docStatus} ${capture ? (capture.warning ? styles.docStatusWarn : styles.docStatusDone) : ''}`}
                      >
                        {capture
                          ? (capture.warning ? 'Captured · check quality' : <><CheckIcon /> Captured</>)
                          : (isActive ? 'Capturing now' : 'Not captured yet')}
                      </span>
                    </span>
                  </button>

                  {capture && (
                    <button
                      type="button"
                      className={styles.docRetake}
                      onClick={() => retake(type)}
                      disabled={isLocked}
                    >
                      Retake
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

        <button
          type="button"
          className={styles.sendButton}
          onClick={onSubmitCredentials}
          disabled={isLocked || !allCaptured}
          aria-busy={isSending}
        >
          {isSending ? <span className={styles.spinner} aria-hidden="true" /> : <SendIcon />}
          {isSending ? 'Sending…' : `Send credentials (${capturedCount}/${DOCUMENTS.length})`}
        </button>

        <p
          className={`${styles.formMessage} ${submission.status === 'error' ? styles.formMessageError : ''}`}
          role={submission.status === 'error' ? 'alert' : 'status'}
        >
          {submission.message || (!allCaptured ? 'Both documents are required before you can send.' : '')}
        </p>
      </section>

      <section className={styles.cameraPanel} aria-label="Camera">
        <p className={styles.cameraLabel}>
          {activeCapture ? `${activeType} photo` : `Capturing: ${activeType}`}
        </p>

        <div className={styles.viewfinder}>
          <video
            ref={videoRef}
            className={`${styles.video} ${isLive && !activeCapture ? '' : styles.hidden}`}
            autoPlay
            playsInline
            muted
            aria-label="Live camera preview"
          />

          {activeCapture && (
            <div className={styles.preview}>
              <img src={activeCapture.image} alt={`Captured ${activeType}`} />
            </div>
          )}

          {isLive && !activeCapture && (
            <div
              ref={frameRef}
              className={styles.guide}
              style={{ '--doc-aspect': activeDoc.aspect }}
              data-shape={activeDoc.aspect > 1 ? 'landscape' : 'portrait'}
              aria-hidden="true"
            >
              <span className={`${styles.corner} ${styles.cornerTL}`} />
              <span className={`${styles.corner} ${styles.cornerTR}`} />
              <span className={`${styles.corner} ${styles.cornerBL}`} />
              <span className={`${styles.corner} ${styles.cornerBR}`} />
            </div>
          )}

          {!isLive && !activeCapture && (
            <div className={styles.placeholder}>
              {camera.status === 'requesting' ? (
                <>
                  <span className={styles.spinner} aria-hidden="true" />
                  <p>Waiting for camera permission…</p>
                </>
              ) : (
                <>
                  <p role="alert">{camera.message}</p>
                  <div className={styles.fallbackActions}>
                    <button type="button" className={styles.retryButton} onClick={() => takePhotoRef.current?.click()} disabled={isLocked}>
                      <CameraIcon /> Take photo of {activeType}
                    </button>
                    <button type="button" className={styles.fallbackSecondary} onClick={() => galleryRef.current?.click()} disabled={isLocked}>
                      <UploadIcon /> Choose from gallery
                    </button>
                    {navigator.mediaDevices?.getUserMedia && (
                      <button type="button" className={styles.fallbackLink} onClick={startCamera}>Try the live camera again</button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          <span className={styles.status}>
            <span className={`${styles.statusDot} ${badge.tone}`} />
            {badge.label}
          </span>

          {(isLive || activeCapture) && (
            <p className={`${styles.caption} ${activeCapture?.warning ? styles.captionWarn : ''}`}>
              {activeCapture
                ? (activeCapture.warning || (activeCapture.source === 'upload'
                  ? 'Cropped to the document’s shape. Check that the whole document and all text are visible.'
                  : 'Looks good. Check that all text is readable.'))
                : activeDoc.hint}
            </p>
          )}
        </div>

        <div className={styles.shutterRow}>
          {activeCapture ? (
            <button
              type="button"
              className={styles.retakeButton}
              onClick={() => retake(activeType)}
              disabled={isLocked}
            >
              Retake {activeType}
            </button>
          ) : (
            <>
              <button
                type="button"
                className={styles.shutter}
                onClick={captureSnapshot}
                disabled={!isLive || isLocked}
                aria-label={`Capture ${activeType}`}
              >
                <span className={styles.shutterInner} />
              </button>
              <button
                type="button"
                className={styles.uploadButton}
                onClick={() => galleryRef.current?.click()}
                disabled={isLocked}
                aria-label={`Upload a photo of your ${activeType}`}
              >
                <UploadIcon /> Upload
              </button>
            </>
          )}
        </div>

        {/* File inputs for the fallback. capture="environment" opens the phone's own camera app (works on
            plain http too); the second one opens the gallery / file picker. */}
        <input ref={takePhotoRef} type="file" accept="image/*" capture="environment" className={styles.fileInput}
          onChange={onPhotoPicked} tabIndex={-1} aria-label={`Take a photo of your ${activeType}`} />
        <input ref={galleryRef} type="file" accept="image/jpeg,image/png,image/webp,image/*" className={styles.fileInput}
          onChange={onPhotoPicked} tabIndex={-1} aria-label={`Choose a photo of your ${activeType}`} />
      </section>
    </main>
  );
}
