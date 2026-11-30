const STATUS = {
  "loading tesseract core": "Открываю чтение",
  "initializing tesseract": "Готовлю чтение",
  "loading language traineddata": "Открываю русский язык",
  "initializing api": "Почти готово",
  "recognizing text": "Читаю строчки",
};

let workerPromise = null;
let onStatus = () => {};

export function setOcrStatus(fn) {
  onStatus = fn;
}

function report(message) {
  const label = STATUS[message.status] || "Читаю скрин";
  if (message.status === "recognizing text" && typeof message.progress === "number") {
    onStatus(`${label} ${Math.round(message.progress * 100)}%`);
    return;
  }
  onStatus(label);
}

function userError(text) {
  const error = new Error(text);
  error.userMessage = text;
  return error;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(userError("Этот снимок не открывается. Сделай скриншот ещё раз или выбери фото в JPEG."));
    };
    image.src = url;
  });
}

function scaleCanvas(image, maxEdge, forOcr) {
  const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: forOcr });
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  if (!forOcr) return canvas;

  const pixels = context.getImageData(0, 0, width, height);
  const data = pixels.data;
  for (let index = 0; index < data.length; index += 4) {
    const gray = 0.299 * data[index] + 0.587 * data[index + 1] + 0.114 * data[index + 2];
    const contrast = Math.min(255, Math.max(0, (gray - 120) * 1.35 + 120));
    data[index] = contrast;
    data[index + 1] = contrast;
    data[index + 2] = contrast;
  }
  context.putImageData(pixels, 0, 0);
  return canvas;
}

function canvasToJpeg(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(userError("Снимок слишком большой. Попробуй другой."));
        return;
      }
      resolve(blob);
    }, "image/jpeg", 0.82);
  });
}

export async function compressPhoto(file) {
  const image = await loadImage(file);
  const blob = await canvasToJpeg(scaleCanvas(image, 1600, false));
  return blob;
}

export async function prepareForReading(file) {
  const image = await loadImage(file);
  return {
    ocrCanvas: scaleCanvas(image, 1800, true),
    blob: await canvasToJpeg(scaleCanvas(image, 1600, false)),
  };
}

async function worker() {
  if (!window.Tesseract) {
    throw userError("Чтение скрина не загрузилось. Обнови страницу и попробуй ещё раз.");
  }
  if (!workerPromise) {
    const base = document.baseURI;
    workerPromise = window.Tesseract.createWorker("rus+eng", 1, {
      workerPath: new URL("vendor/tesseract/worker.min.js", base).href,
      corePath: new URL("vendor/tesseract/core", base).href,
      langPath: new URL("vendor/tesseract/lang", base).href,
      workerBlobURL: false,
      gzip: true,
      cacheMethod: "write",
      logger: report,
      errorHandler: (error) => console.error(error),
    }).catch((error) => {
      workerPromise = null;
      throw error;
    });
  }
  return workerPromise;
}

export async function recognizeCanvas(canvas) {
  const reader = await worker();
  const result = await reader.recognize(canvas, {}, {
    text: true,
    blocks: false,
    hocr: false,
    tsv: false,
  });
  return result?.data?.text || "";
}
