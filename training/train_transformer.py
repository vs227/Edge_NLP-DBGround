"""
Fine-tuning script for Seq2Seq Transformer (T5-small) for Natural Language to SQL Translation.
Complies with:
- Unit III: Transformer Architecture (Encoder, Decoder, Multi-Head Attention, Positional Encoding, MT)
- Unit IV: Pretraining & Fine-Tuning (Seq-to-Seq), Evaluation (BLEU, Exact Match, Loss)
"""

import os
import csv
import time
import torch
from pathlib import Path
from torch.utils.data import Dataset, DataLoader
from transformers import AutoTokenizer, AutoModelForSeq2SeqLM
from nltk.translate.bleu_score import sentence_bleu, SmoothingFunction

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_PATH = BASE_DIR / "training" / "text_to_sql.csv"
SAVE_DIR = BASE_DIR / "models" / "transformer_sql_model"
SAVE_DIR.mkdir(parents=True, exist_ok=True)

MODEL_NAME = "t5-small"
EPOCHS = 6
BATCH_SIZE = 8
LR = 5e-4
MAX_LEN = 128

class SQLDataset(Dataset):
    def __init__(self, pairs, tokenizer, max_len=128):
        self.pairs = pairs
        self.tokenizer = tokenizer
        self.max_len = max_len

    def __len__(self):
        return len(self.pairs)

    def __getitem__(self, idx):
        nl, sql = self.pairs[idx]
        prompt = f"translate English to SQL: {nl}"

        input_enc = self.tokenizer(
            prompt,
            max_length=self.max_len,
            padding="max_length",
            truncation=True,
            return_tensors="pt"
        )
        target_enc = self.tokenizer(
            sql,
            max_length=self.max_len,
            padding="max_length",
            truncation=True,
            return_tensors="pt"
        )

        labels = target_enc.input_ids.squeeze()
        labels[labels == self.tokenizer.pad_token_id] = -100

        return {
            "input_ids": input_enc.input_ids.squeeze(),
            "attention_mask": input_enc.attention_mask.squeeze(),
            "labels": labels,
            "raw_nl": nl,
            "raw_sql": sql
        }

def compute_corpus_bleu(preds, refs):
    smoother = SmoothingFunction().method1
    scores = []
    for pred, ref in zip(preds, refs):
        p_tokens = pred.split()
        r_tokens = [ref.split()]
        scores.append(sentence_bleu(r_tokens, p_tokens, smoothing_function=smoother))
    return (sum(scores) / len(scores)) * 100 if scores else 0.0

def train():
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"=== Starting Transformer Training on {device} ===")

    # 1. Load Data
    pairs = []
    with open(DATA_PATH, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for r in reader:
            pairs.append((r["input_text"].strip(), r["target_sql"].strip()))

    split_idx = int(0.85 * len(pairs))
    train_pairs = pairs[:split_idx]
    val_pairs = pairs[split_idx:]
    print(f"Dataset split: {len(train_pairs)} training pairs, {len(val_pairs)} validation pairs.")

    # 2. Tokenizer & Model
    print(f"Loading base Seq2Seq Transformer ({MODEL_NAME})...")
    tokenizer = AutoTokenizer.from_pretrained(MODEL_NAME)
    model = AutoModelForSeq2SeqLM.from_pretrained(MODEL_NAME).to(device)

    train_ds = SQLDataset(train_pairs, tokenizer, MAX_LEN)
    val_ds = SQLDataset(val_pairs, tokenizer, MAX_LEN)

    train_loader = DataLoader(train_ds, batch_size=BATCH_SIZE, shuffle=True)
    val_loader = DataLoader(val_ds, batch_size=BATCH_SIZE, shuffle=False)

    optimizer = torch.optim.AdamW(model.parameters(), lr=LR)

    # 3. Training Loop
    t_start = time.time()
    for epoch in range(1, EPOCHS + 1):
        model.train()
        total_loss = 0.0

        for batch in train_loader:
            optimizer.zero_grad()
            input_ids = batch["input_ids"].to(device)
            attention_mask = batch["attention_mask"].to(device)
            labels = batch["labels"].to(device)

            outputs = model(
                input_ids=input_ids,
                attention_mask=attention_mask,
                labels=labels
            )
            loss = outputs.loss
            loss.backward()
            optimizer.step()
            total_loss += loss.item()

        avg_train_loss = total_loss / len(train_loader)

        # Validation (Exact Match & BLEU)
        model.eval()
        val_loss = 0.0
        exact_matches = 0
        preds_list = []
        refs_list = []

        with torch.no_grad():
            for batch in val_loader:
                input_ids = batch["input_ids"].to(device)
                attention_mask = batch["attention_mask"].to(device)
                labels = batch["labels"].to(device)

                outputs = model(
                    input_ids=input_ids,
                    attention_mask=attention_mask,
                    labels=labels
                )
                val_loss += outputs.loss.item()

                generated_ids = model.generate(
                    input_ids=input_ids,
                    attention_mask=attention_mask,
                    max_new_tokens=64
                )
                pred_sqls = tokenizer.batch_decode(generated_ids, skip_special_tokens=True)

                for pred, ref in zip(pred_sqls, batch["raw_sql"]):
                    p_clean = pred.strip().lower()
                    r_clean = ref.strip().lower()
                    if p_clean == r_clean:
                        exact_matches += 1
                    preds_list.append(p_clean)
                    refs_list.append(r_clean)

        avg_val_loss = val_loss / len(val_loader)
        em_acc = (exact_matches / len(val_pairs)) * 100
        bleu_score = compute_corpus_bleu(preds_list, refs_list)

        print(f"Epoch {epoch}/{EPOCHS} | Train Loss: {avg_train_loss:.4f} | Val Loss: {avg_val_loss:.4f} | EM: {em_acc:.2f}% | BLEU: {bleu_score:.2f}")

    train_time = round(time.time() - t_start, 2)
    print(f"\nTraining finished in {train_time} seconds!")

    # 4. Save Fine-Tuned Model
    print(f"Saving fine-tuned Transformer model to {SAVE_DIR}...")
    model.save_pretrained(SAVE_DIR)
    tokenizer.save_pretrained(SAVE_DIR)
    print("Model saved successfully!")

    # 5. Quick Test Demonstration
    print("\n--- Test Inferences ---")
    model.eval()
    test_queries = [
        "What is the latest temperature of M02?",
        "Which machine has the highest temperature?",
        "Average energy consumption of M01 in the last hour",
        "Which machine produced the most units today?",
        "When was M05 last maintained?"
    ]
    for q in test_queries:
        inp = tokenizer(f"translate English to SQL: {q}", return_tensors="pt").to(device)
        out = model.generate(inp.input_ids, max_new_tokens=64)
        gen_sql = tokenizer.decode(out[0], skip_special_tokens=True)
        print(f"NL:  {q}")
        print(f"SQL: {gen_sql}\n")

if __name__ == "__main__":
    train()
