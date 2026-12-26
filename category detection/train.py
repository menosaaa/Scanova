import json
from pathlib import Path

import torch
import torch.nn as nn
from PIL import Image, ImageFile
from sklearn.metrics import accuracy_score, classification_report
from sklearn.model_selection import train_test_split
from torch.utils.data import DataLoader, TensorDataset
from torchvision import models, transforms


ImageFile.LOAD_TRUNCATED_IMAGES = True


BASE_DIR = Path(__file__).resolve().parent.parent
DATASETS_DIR = BASE_DIR.parent / "datasets"
OUT_DIR = Path(__file__).resolve().parent

# 4 categories to detect
CATEGORIES = {
    "Bone fracture": ("bone_xray", "Bone"),
    "BrainTumor": ("brain_mri", "Brain"),
    "Chest X-Ray": ("chest_xray", "Lung"),
    "Kidney Stone Detection": ("kidney_stone", "Kidney"),
}
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
MAX_PER_CLASS = 1000
SEED = 42


def load_image_paths():
    # pick 1000 images from each folder so all 4 classes are balanced
    class_keys = [v[0] for v in CATEGORIES.values()]
    samples = []

    for idx, (folder, (key, _)) in enumerate(CATEGORIES.items()):
        files = sorted(p for p in (DATASETS_DIR / folder).rglob("*") if p.suffix.lower() in IMAGE_EXTS)
        for p in files[:MAX_PER_CLASS]:
            samples.append((p, idx))

    return samples, class_keys


def extract_features(samples, backbone, preprocess):
    # run each image through the frozen MobileNetV3 backbone to get 576 features
    backbone.eval()
    tensors, labels = [], []
    for path, lbl in samples:
        try:
            img = Image.open(path).convert("RGB")
            tensors.append(preprocess(img))
            labels.append(lbl)
        except Exception:
            continue

    features = []
    with torch.no_grad():
        for i in range(0, len(tensors), 32):
            batch = torch.stack(tensors[i:i + 32])
            features.append(backbone(batch).flatten(1))

    return torch.cat(features, dim=0), torch.tensor(labels, dtype=torch.long)


class CategoryDetector(nn.Module):
    # bundles preprocessing + MobileNetV3 + trained head into one .pt file
    def __init__(self, features, avgpool, head):
        super().__init__()
        self.features = features
        self.avgpool = avgpool
        self.head = head
        self.register_buffer("mean", torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1))
        self.register_buffer("std", torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        x = nn.functional.interpolate(x, size=(224, 224), mode="bilinear", align_corners=False)
        x = x.mean(dim=1, keepdim=True).repeat(1, 3, 1, 1)  # grayscale so colors don't fool the model
        x = (x - self.mean) / self.std
        x = self.avgpool(self.features(x)).flatten(1)
        return self.head(x)


def main():
    torch.manual_seed(SEED)

    # STEP 1: collect balanced image paths and split 80% train / 20% test
    samples, class_keys = load_image_paths()
    labels = [lbl for _, lbl in samples]
    train_data, test_data = train_test_split(samples, test_size=0.2, random_state=SEED, stratify=labels)

    # STEP 2: load pretrained MobileNetV3-Small and define image preprocessing
    base = models.mobilenet_v3_small(weights=models.MobileNet_V3_Small_Weights.DEFAULT)
    backbone = nn.Sequential(base.features, base.avgpool)
    preprocess = transforms.Compose([
        transforms.Resize((224, 224)),
        transforms.Grayscale(num_output_channels=3),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])

    # STEP 3: extract 576 features per image
    train_x, train_y = extract_features(train_data, backbone, preprocess)
    test_x, test_y = extract_features(test_data, backbone, preprocess)

    # STEP 4: build and train the 4-class classifier head for 30 epochs
    head = nn.Sequential(nn.Dropout(0.2), nn.Linear(train_x.shape[1], len(class_keys)))
    optimizer = torch.optim.Adam(head.parameters(), lr=1e-3, weight_decay=1e-4)
    loss_fn = nn.CrossEntropyLoss()
    loader = DataLoader(TensorDataset(train_x, train_y), batch_size=64, shuffle=True)

    for epoch in range(1, 31):
        head.train()
        for bx, by in loader:
            optimizer.zero_grad()
            loss = loss_fn(head(bx), by)
            loss.backward()
            optimizer.step()

    # STEP 5: check accuracy on the 800 test images
    head.eval()
    with torch.no_grad():
        preds = torch.argmax(head(test_x), dim=1).numpy()
    acc = accuracy_score(test_y.numpy(), preds)
    print(f"Test Accuracy: {acc * 100:.2f}%")
    print(classification_report(test_y.numpy(), preds, target_names=class_keys, digits=4))

    # STEP 6: export the full model to TorchScript (.pt) + save labels.json
    full_model = CategoryDetector(base.features, base.avgpool, head).eval()
    torch.jit.trace(full_model, torch.rand(1, 3, 256, 256)).save(str(OUT_DIR / "category_detector.pt"))

    meta = {
        "classes": [{"index": i, "category": k, "title": dict(CATEGORIES.values())[k]} for i, k in enumerate(class_keys)],
        "test_accuracy": round(float(acc), 4),
    }
    (OUT_DIR / "labels.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
