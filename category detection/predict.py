import json
import sys
from pathlib import Path

import torch
from PIL import Image
from torchvision import transforms

# paths to the saved TorchScript model and class labels
BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = BASE_DIR / "category_detector.pt"
LABELS_PATH = BASE_DIR / "labels.json"

# cache the model and labels in memory so we don't reload on every call
_MODEL = None
_LABELS = None
_TO_TENSOR = transforms.ToTensor()


def _load():
    global _MODEL, _LABELS
    if _MODEL is None:
        _MODEL = torch.jit.load(str(MODEL_PATH), map_location="cpu")
        _MODEL.eval()
    if _LABELS is None:
        _LABELS = json.loads(LABELS_PATH.read_text(encoding="utf-8"))["classes"]
    return _MODEL, _LABELS


def predict_category(image_source) -> dict:
    # accepts either a file path or an already-opened PIL Image
    model, classes = _load()
    if isinstance(image_source, Image.Image):
        img = image_source.convert("RGB")
    else:
        img = Image.open(image_source).convert("RGB")

    # model handles resizing, grayscale, and normalization internally
    tensor = _TO_TENSOR(img).unsqueeze(0)
    with torch.no_grad():
        logits = model(tensor)
        probs = torch.softmax(logits, dim=1).squeeze(0)

    best_idx = int(torch.argmax(probs).item())
    best = classes[best_idx]
    return {
        "category": best["category"],
        "title": best["title"],
        "confidence": round(float(probs[best_idx].item()), 4),
        "probabilities": {
            c["category"]: round(float(probs[c["index"]].item()), 4)
            for c in classes
        },
    }


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python predict.py <image_path>")
        sys.exit(1)
    result = predict_category(sys.argv[1])
    print(json.dumps(result, indent=2))
