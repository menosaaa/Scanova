// category config and class labels for each scan type
const MEDICAL_DOMAINS = {
  brain_mri: {
    id: "brain_mri",
    title: "Brain Tumor (MRI)",
    shortName: "Brain Tumor MRI",
    kaggleDataset: "masoudnickparvar/brain-tumor-mri-dataset",
    modality: "Magnetic Resonance Imaging (MRI)",
    subModality: "Brain MRI Scan",
    sampleImage: "assets/images/brain_mri.jpg",
    classes: [
      { id: "glioma", name: "Glioma Tumor", probability: 0.934, severity: "Neoplasm Detected" },
      { id: "meningioma", name: "Meningioma Tumor", probability: 0.042, severity: "Differential" },
      { id: "pituitary", name: "Pituitary Tumor", probability: 0.018, severity: "Differential" },
      { id: "notumor", name: "No Tumor (Normal)", probability: 0.006, severity: "Negative" }
    ],
    clinicalFindings: [
      "Well-circumscribed hyperintense intra-axial mass in the right temporoparietal lobe.",
      "Peritumoral vasogenic edema with mild mass effect on the frontal horn of the lateral ventricle.",
      "Consistent with glial neoplasm (Glioma class) in accordance with the Brain Tumor MRI benchmark dataset."
    ]
  },

  bone_xray: {
    id: "bone_xray",
    title: "Bone Fracture (X-Ray)",
    shortName: "Bone Fracture X-Ray",
    kaggleDataset: "bmadushanirodrigo/fracture-multi-region-x-ray-data",
    modality: "Digital Radiography (X-Ray)",
    subModality: "Forearm & Wrist Region",
    sampleImage: "assets/images/bone_xray.jpg",
    classes: [
      { id: "fractured", name: "Fractured (Bone Fracture Detected)", probability: 0.965, severity: "Acute Fracture / Displaced" },
      { id: "not_fractured", name: "Not Fractured (Normal Intact Bone)", probability: 0.035, severity: "Negative / Clear" }
    ],
    clinicalFindings: [
      "Transverse cortical disruption of the distal radial metaphysis with dorsal angulation.",
      "Trabecular discontinuity and adjacent soft tissue swelling at the fracture margin.",
      "Positive identification for 'Fractured' class under the Multi-Region X-Ray benchmark dataset."
    ]
  },

  chest_xray: {
    id: "chest_xray",
    title: "Lung Disease (Chest X-Ray)",
    shortName: "Chest Radiograph",
    kaggleDataset: "tawsifurrahman/covid19-radiography-database",
    modality: "Chest Radiography (CXR)",
    subModality: "Posteroanterior (PA) Upright",
    sampleImage: "assets/images/chest_xray.jpg",
    classes: [
      { id: "normal", name: "Normal (Clear Lungs)", probability: 0.941, severity: "Negative" },
      { id: "pneumonia", name: "Pneumonia", probability: 0.042, severity: "Infectious Finding" },
      { id: "tuberculosis", name: "Tuberculosis", probability: 0.017, severity: "Infectious Finding" }
    ],
    clinicalFindings: [
      "Clear lung fields with normal cardiothoracic ratio and sharp costophrenic angles.",
      "Evaluated for Pneumonia, Tuberculosis, and Normal pulmonary findings."
    ]
  },

  kidney_stone: {
    id: "kidney_stone",
    title: "Kidney Stone (Renal CT)",
    shortName: "Kidney Stone CT",
    kaggleDataset: "Kidney Stone Detection Dataset (Stone vs Non-Stone)",
    modality: "Abdominal Computed Tomography (CT)",
    subModality: "Renal Calculus Analysis",
    sampleImage: "assets/images/kidney_stone.jpg",
    classes: [
      { id: "stone", name: "Kidney Stone Detected", probability: 0.952, severity: "Renal Calculus Detected" },
      { id: "non_stone", name: "Normal (Non-Stone)", probability: 0.048, severity: "Negative / Clear" }
    ],
    clinicalFindings: [
      "Hyperdense calcific focus identified within the renal collecting system consistent with nephrolithiasis.",
      "No acute hydronephrosis or perinephric fat stranding observed on visual inspection.",
      "Positive identification for 'Stone' class under the Kidney Stone Detection dataset."
    ]
  }
};

window.MEDICAL_DOMAINS = MEDICAL_DOMAINS;

