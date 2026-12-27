/-!
# Formal Verification of Receipt Bill Splitter (`src/tools/bill-splitter/engine.ts`)

Machine-checked Lean 4 proofs (zero `sorry`, zero external dependencies) for the
exact-integer Largest Remainder (Hamilton) cent allocation algorithm and full
receipt penny conservation.

Proved properties:
1. `allocateCents_length`: output length always equals input bucket count.
2. `allocateCents_sum`: exact penny conservation (`∑ allocᵢ = total` whenever `∑ wᵢ > 0`).
3. `allocateCents_quota_floor`: every bucket receives at least `⌊total * wᵢ / W⌋`.
4. `allocateCents_quota_ceil`: every bucket receives at most `⌈total * wᵢ / W⌉`
   (the strict Hamilton quota upper bound — exact multiples never receive a stray penny).
5. `allocateCents_zero_weight`: zero-weight buckets always receive `0` cents.
6. `proportionalDiscount_le_items`: proportional discounts never exceed a person's item share.
7. `proportionalBill_conserves_total`: across an arbitrary multi-item receipt with
   proportional discount, tax, tip, and fees, `∑ personTotalᵢ = (subtotal - discount) + tax + tip + fee`.
-/

namespace BillSplitter

/-! ## Core Algorithm (1-to-1 with `allocateCents` in `src/tools/bill-splitter/engine.ts`) -/

/-- Pair each element with its 0-based index starting from `start`. -/
def withIndices (start : Nat) : List Nat → List (Nat × Nat)
  | [] => []
  | w :: ws => (start, w) :: withIndices (start + 1) ws

/-- Descending remainder order, breaking ties by ascending original index. -/
def remLe (a b : Nat × Nat) : Bool :=
  (a.2 > b.2) || (a.2 == b.2 && a.1 ≤ b.1)

/-- Stable insertion sort (matches any total-order comparison sort uniquely on distinct indices). -/
def insertBy (le : α → α → Bool) (x : α) : List α → List α
  | [] => [x]
  | y :: ys => if le x y then x :: y :: ys else y :: insertBy le x ys

def sortBy (le : α → α → Bool) : List α → List α
  | [] => []
  | x :: xs => insertBy le x (sortBy le xs)

/-- Positive-weight entries mapped to `(index, (total * weight) % W)`. -/
def rankedEntries (total W : Nat) (ws : List Nat) : List (Nat × Nat) :=
  ((withIndices 0 ws).filter (fun p => p.2 > 0)).map (fun p => (p.1, (total * p.2) % W))

/-- Largest Remainder (Hamilton) cent allocator in exact integer arithmetic. -/
def allocateCents (total : Nat) (ws : List Nat) : List Nat :=
  let W := ws.sum
  if W == 0 then
    ws.map (fun _ => 0)
  else
    let floors := ws.map (fun w => (total * w) / W)
    let leftover := total - floors.sum
    let ranked := sortBy remLe (rankedEntries total W ws)
    let winners := (ranked.take leftover).map Prod.fst
    (withIndices 0 ws).map (fun p =>
      (total * p.2) / W + (if p.1 ∈ winners then 1 else 0))

/-! ## List & Sorting Lemmas -/

private theorem sum_append (l₁ l₂ : List Nat) : (l₁ ++ l₂).sum = l₁.sum + l₂.sum := by
  induction l₁ with
  | nil => simp
  | cons x xs ih => simp [ih]; omega

private theorem sum_map_eq_zero {α : Type} {xs : List α} {f : α → Nat}
    (h : ∀ x ∈ xs, f x = 0) : (xs.map f).sum = 0 := by
  induction xs with
  | nil => rfl
  | cons x xs ih =>
    simp [h x (List.mem_cons_self _ _), ih (fun y hy => h y (List.mem_cons_of_mem _ hy))]

private theorem withIndices_length (start : Nat) (ws : List Nat) :
    (withIndices start ws).length = ws.length := by
  induction ws generalizing start with
  | nil => rfl
  | cons _ _ ih => simp [withIndices, ih]

private theorem withIndices_getElem (start : Nat) (ws : List Nat) (i : Nat)
    (hi : i < (withIndices start ws).length) :
    (withIndices start ws)[i] = (start + i, ws[i]'(by simpa [withIndices_length] using hi)) := by
  induction ws generalizing start i with
  | nil => simp [withIndices] at hi
  | cons w ws ih =>
    cases i with
    | zero => simp [withIndices]
    | succ i =>
      simp only [withIndices, List.getElem_cons_succ]
      rw [ih (start + 1) i]
      congr 1
      omega

private theorem mem_withIndices_bounds {start : Nat} {ws : List Nat} {p : Nat × Nat}
    (hp : p ∈ withIndices start ws) :
    start ≤ p.1 ∧ p.1 < start + ws.length := by
  induction ws generalizing start with
  | nil => simp [withIndices] at hp
  | cons w ws ih =>
    simp only [withIndices, List.mem_cons] at hp
    rcases hp with rfl | hp
    · simp
    · have ⟨h1, h2⟩ := ih hp
      simp only [List.length_cons]
      omega

private theorem mem_withIndices_getElem {start : Nat} {ws : List Nat} {p : Nat × Nat}
    (hp : p ∈ withIndices start ws) :
    ∃ (h : p.1 - start < ws.length), ws[p.1 - start]'h = p.2 := by
  induction ws generalizing start with
  | nil => simp [withIndices] at hp
  | cons w ws ih =>
    simp only [withIndices, List.mem_cons] at hp
    rcases hp with rfl | hp
    · exact ⟨by simp, by simp⟩
    · have ⟨h1, _⟩ := mem_withIndices_bounds hp
      have ⟨hidx, hval⟩ := ih hp
      refine ⟨by simp only [List.length_cons]; omega, ?_⟩
      have hsub : p.1 - start = (p.1 - (start + 1)) + 1 := by omega
      simp [hsub, hval]

private theorem withIndices_fst_nodup (start : Nat) (ws : List Nat) :
    ((withIndices start ws).map Prod.fst).Nodup := by
  induction ws generalizing start with
  | nil => simp [withIndices]
  | cons w ws ih =>
    simp only [withIndices, List.map_cons, List.nodup_cons]
    refine ⟨?_, ih (start + 1)⟩
    intro hmem
    rw [List.mem_map] at hmem
    rcases hmem with ⟨p, hp, hfst⟩
    have ⟨hge, _⟩ := mem_withIndices_bounds hp
    omega

private theorem insertBy_perm (le : α → α → Bool) (x : α) (xs : List α) :
    List.Perm (insertBy le x xs) (x :: xs) := by
  induction xs with
  | nil => exact List.Perm.refl _
  | cons y ys ih =>
    simp only [insertBy]
    split
    · exact List.Perm.refl _
    · exact (List.Perm.cons y ih).trans (List.Perm.swap x y ys)

private theorem sortBy_perm (le : α → α → Bool) (xs : List α) :
    List.Perm (sortBy le xs) xs := by
  induction xs with
  | nil => exact List.Perm.refl _
  | cons x xs ih =>
    exact (insertBy_perm le x (sortBy le xs)).trans (List.Perm.cons x ih)

private theorem remLe_snd_ge {a b : Nat × Nat} (h : remLe a b = true) : b.2 ≤ a.2 := by
  simp only [remLe, Bool.or_eq_true, Bool.and_eq_true, decide_eq_true_eq, beq_iff_eq] at h
  omega

private theorem remLe_false_snd_le {a b : Nat × Nat} (h : remLe a b = false) : a.2 ≤ b.2 := by
  simp only [remLe, Bool.or_eq_false_iff, Bool.and_eq_false_iff, decide_eq_false_iff_not,
    beq_eq_false_iff_ne] at h
  omega

private theorem insertBy_rem_pairwise (x : Nat × Nat) (xs : List (Nat × Nat))
    (hxs : xs.Pairwise (fun a b => b.2 ≤ a.2)) :
    (insertBy remLe x xs).Pairwise (fun a b => b.2 ≤ a.2) := by
  induction xs with
  | nil => simp [insertBy]
  | cons y ys ih =>
    simp only [insertBy]
    cases hxy : remLe x y
    · simp only [Bool.false_eq_true, ↓reduceIte]
      rw [List.pairwise_cons] at hxs ⊢
      refine ⟨?_, ih hxs.2⟩
      intro z hz
      have hmem : z ∈ x :: ys := (insertBy_perm remLe x ys).subset hz
      rcases List.mem_cons.mp hmem with rfl | hzy
      · exact remLe_false_snd_le hxy
      · exact hxs.1 z hzy
    · simp only [↓reduceIte]
      rw [List.pairwise_cons] at hxs ⊢
      refine ⟨?_, List.pairwise_cons.mpr hxs⟩
      intro z hz
      rcases List.mem_cons.mp hz with rfl | hzy
      · exact remLe_snd_ge hxy
      · exact Nat.le_trans (hxs.1 z hzy) (remLe_snd_ge hxy)

private theorem sortBy_rem_pairwise (xs : List (Nat × Nat)) :
    (sortBy remLe xs).Pairwise (fun a b => b.2 ≤ a.2) := by
  induction xs with
  | nil => simp [sortBy]
  | cons x xs ih => exact insertBy_rem_pairwise x (sortBy remLe xs) ih

private theorem perm_sum_eq {l₁ l₂ : List Nat} (h : List.Perm l₁ l₂) : l₁.sum = l₂.sum := by
  induction h with
  | nil => rfl
  | cons x _ ih => simp [ih]
  | swap x y l => simp; omega
  | trans _ _ ih1 ih2 => exact ih1.trans ih2

private theorem nodup_filter_map_fst (p : Nat × Nat → Bool) (xs : List (Nat × Nat))
    (h : (xs.map Prod.fst).Nodup) :
    ((xs.filter p).map Prod.fst).Nodup := by
  induction xs with
  | nil => simp
  | cons x xs ih =>
    simp only [List.map_cons, List.nodup_cons] at h
    simp only [List.filter_cons]
    split
    · simp only [List.map_cons, List.nodup_cons]
      refine ⟨?_, ih h.2⟩
      intro hmem
      rw [List.mem_map] at hmem
      rcases hmem with ⟨q, hq, hfst⟩
      have hq' : q ∈ xs := (List.mem_filter.mp hq).1
      exact h.1 (List.mem_map.mpr ⟨q, hq', hfst⟩)
    · exact ih h.2

private theorem nodup_take {α : Type} {xs : List α} (n : Nat) (h : xs.Nodup) :
    (xs.take n).Nodup := by
  induction xs generalizing n with
  | nil => simp
  | cons x xs ih =>
    cases n with
    | zero => simp
    | succ n =>
      simp only [List.nodup_cons] at h
      simp only [List.take_succ_cons, List.nodup_cons]
      exact ⟨fun hm => h.1 (List.mem_of_mem_take hm), ih n h.2⟩

private theorem rankedEntries_fst_nodup (total W : Nat) (ws : List Nat) :
    ((rankedEntries total W ws).map Prod.fst).Nodup := by
  have h1 := nodup_filter_map_fst (fun p => p.2 > 0) (withIndices 0 ws) (withIndices_fst_nodup 0 ws)
  simpa [rankedEntries, List.map_map] using h1

private theorem sum_map_add {α : Type} (xs : List α) (f g : α → Nat) :
    (xs.map (fun x => f x + g x)).sum = (xs.map f).sum + (xs.map g).sum := by
  induction xs with
  | nil => simp
  | cons x xs ih => simp [ih]; omega

private theorem sum_map_withIndices_snd (start : Nat) (ws : List Nat) (f : Nat → Nat) :
    ((withIndices start ws).map (fun p => f p.2)).sum = (ws.map f).sum := by
  induction ws generalizing start with
  | nil => simp [withIndices]
  | cons w ws ih => simp [withIndices, ih]

private theorem sum_indicator_eq (start : Nat) (ws : List Nat) (a : Nat)
    (hlo : start ≤ a) (hhi : a < start + ws.length) :
    ((withIndices start ws).map (fun p => if p.1 = a then 1 else 0)).sum = 1 := by
  induction ws generalizing start with
  | nil =>
    simp only [List.length_nil] at hhi
    omega
  | cons w ws ih =>
    simp only [withIndices, List.map_cons, List.sum_cons]
    by_cases h : start = a
    · subst h
      have hzero :
          ((withIndices (start + 1) ws).map (fun p => if p.1 = start then 1 else 0)).sum = 0 := by
        apply sum_map_eq_zero
        intro p hp
        have ⟨hge, _⟩ := mem_withIndices_bounds hp
        have hne : p.1 ≠ start := by omega
        simp [hne]
      simp [hzero]
    · simp only [h, ↓reduceIte, Nat.zero_add]
      exact ih (start + 1) (by omega) (by simp only [List.length_cons] at hhi; omega)

private theorem sum_indicators_nodup (start : Nat) (ws : List Nat) (winners : List Nat)
    (hnodup : winners.Nodup)
    (hbounds : ∀ k ∈ winners, start ≤ k ∧ k < start + ws.length) :
    ((withIndices start ws).map (fun p => if p.1 ∈ winners then 1 else 0)).sum =
      winners.length := by
  induction winners with
  | nil =>
    simpa using sum_map_eq_zero (xs := withIndices start ws) (f := fun _ => 0) (fun _ _ => rfl)
  | cons a rest ih =>
    simp only [List.nodup_cons] at hnodup
    have hsplit :
        (withIndices start ws).map (fun p => if p.1 ∈ a :: rest then 1 else 0) =
        (withIndices start ws).map
          (fun p => (if p.1 = a then 1 else 0) + (if p.1 ∈ rest then 1 else 0)) := by
      apply List.map_congr_left
      intro p _
      by_cases hpa : p.1 = a
      · subst hpa
        simp [hnodup.1]
      · simp [hpa]
    rw [hsplit, sum_map_add]
    have ha := hbounds a (List.mem_cons_self _ _)
    rw [sum_indicator_eq start ws a ha.1 ha.2]
    rw [ih hnodup.2 (fun k hk => hbounds k (List.mem_cons_of_mem _ hk))]
    simp [Nat.add_comm]

/-! ## Arithmetic Core of Hamilton Apportionment -/

/-- Fundamental division-remainder sum identity across all buckets. -/
theorem sum_div_add_mod (total W : Nat) (ws : List Nat) :
    W * (ws.map (fun w => (total * w) / W)).sum +
      (ws.map (fun w => (total * w) % W)).sum = total * ws.sum := by
  induction ws with
  | nil => simp
  | cons w ws ih =>
    simp only [List.map_cons, List.sum_cons, Nat.mul_add]
    have hdm : W * ((total * w) / W) + (total * w) % W = total * w := Nat.div_add_mod (total * w) W
    omega

/-- The sum of floored shares never exceeds `total`. -/
theorem sum_floors_le (total : Nat) (ws : List Nat) (hW : ws.sum > 0) :
    (ws.map (fun w => (total * w) / ws.sum)).sum ≤ total := by
  have hid := sum_div_add_mod total ws.sum ws
  have hle : ws.sum * (ws.map (fun w => (total * w) / ws.sum)).sum ≤ ws.sum * total := by
    rw [Nat.mul_comm ws.sum total]
    omega
  exact Nat.le_of_mul_le_mul_left hle hW

private theorem withIndices_filter_pos_length (start : Nat) (ws : List Nat) :
    ((withIndices start ws).filter (fun p => p.2 > 0)).length = ws.countP (fun w => decide (w > 0)) := by
  induction ws generalizing start with
  | nil => simp [withIndices]
  | cons w ws ih =>
    simp only [withIndices, List.filter_cons, List.countP_cons]
    cases h : decide (w > 0) <;> simp [h, ih]

private theorem sum_rems_le_posCount (total W : Nat) (hW : W > 0) (ws : List Nat) :
    (ws.map (fun w => (total * w) % W)).sum ≤
      (W - 1) * ws.countP (fun w => decide (w > 0)) := by
  induction ws with
  | nil => simp
  | cons w ws ih =>
    simp only [List.map_cons, List.sum_cons, List.countP_cons]
    cases h : decide (w > 0)
    · have hw0 : w = 0 := by
        have : ¬ (w > 0) := of_decide_eq_false h
        omega
      subst hw0
      simp only [Nat.mul_zero, Nat.zero_mod, Nat.zero_add, Bool.false_eq_true, ↓reduceIte]
      exact ih
    · have hmod : (total * w) % W < W := Nat.mod_lt _ hW
      simp only [↓reduceIte, Nat.mul_add, Nat.mul_one]
      omega

/-- Every positive-weight bucket receives at most +1 penny: `leftover ≤ #positive_buckets`. -/
theorem leftover_le_ranked_length (total : Nat) (ws : List Nat) (hW : ws.sum > 0) :
    total - (ws.map (fun w => (total * w) / ws.sum)).sum ≤
      (rankedEntries total ws.sum ws).length := by
  have hlen : (rankedEntries total ws.sum ws).length = ws.countP (fun w => decide (w > 0)) := by
    simp [rankedEntries, withIndices_filter_pos_length]
  rw [hlen]
  have hid := sum_div_add_mod total ws.sum ws
  have hfl := sum_floors_le total ws hW
  have hrem := sum_rems_le_posCount total ws.sum hW ws
  have hmul :
      ws.sum * (total - (ws.map (fun w => (total * w) / ws.sum)).sum) =
        (ws.map (fun w => (total * w) % ws.sum)).sum := by
    rw [Nat.mul_sub_left_distrib, Nat.mul_comm ws.sum total]
    omega
  have hbound :
      ws.sum * (total - (ws.map (fun w => (total * w) / ws.sum)).sum) ≤
        ws.sum * ws.countP (fun w => decide (w > 0)) := by
    have h1 : (ws.sum - 1) * ws.countP (fun w => decide (w > 0)) ≤
        ws.sum * ws.countP (fun w => decide (w > 0)) :=
      Nat.mul_le_mul_right _ (Nat.sub_le _ _)
    omega
  exact Nat.le_of_mul_le_mul_left hbound hW

private theorem rankedEntries_rem_sum (total W : Nat) (ws : List Nat) :
    ((rankedEntries total W ws).map Prod.snd).sum = (ws.map (fun w => (total * w) % W)).sum := by
  have helper : ∀ (start : Nat) (l : List Nat),
      ((((withIndices start l).filter (fun p => p.2 > 0)).map
        (fun p => (p.1, (total * p.2) % W))).map Prod.snd).sum =
      (l.map (fun w => (total * w) % W)).sum := by
    intro start l
    induction l generalizing start with
    | nil => simp [withIndices]
    | cons w ws ih =>
      simp only [withIndices, List.filter_cons]
      cases h : decide (w > 0)
      · have hw0 : w = 0 := by
          have : ¬ (w > 0) := of_decide_eq_false h
          omega
        subst hw0
        simp only [Bool.false_eq_true, ↓reduceIte, List.map_cons, List.sum_cons, Nat.mul_zero,
          Nat.zero_mod, Nat.zero_add]
        exact ih (start + 1)
      · simp only [↓reduceIte, List.map_cons, List.sum_cons]
        rw [ih (start + 1)]
  exact helper 0 ws

private theorem sum_snd_le_of_lt (W : Nat) (hW : W > 0) (xs : List (Nat × Nat))
    (hlt : ∀ p ∈ xs, p.2 < W) :
    (xs.map Prod.snd).sum ≤ (W - 1) * xs.length := by
  induction xs with
  | nil => simp
  | cons p ps ih =>
    have hp : p.2 < W := hlt p (List.mem_cons_self _ _)
    have hps := ih (fun q hq => hlt q (List.mem_cons_of_mem _ hq))
    simp only [List.map_cons, List.sum_cons, List.length_cons, Nat.mul_add, Nat.mul_one]
    omega

private theorem zero_rem_tail_sum {x : Nat × Nat} {xs : List (Nat × Nat)}
    (hpw : (x :: xs).Pairwise (fun a b => b.2 ≤ a.2)) (hx : x.2 = 0) :
    ((x :: xs).map Prod.snd).sum = 0 := by
  rw [List.pairwise_cons] at hpw
  simp only [List.map_cons, List.sum_cons, hx, Nat.zero_add]
  exact sum_map_eq_zero (fun y hy => by have := hpw.1 y hy; omega)

/-- If `(idx, 0)` appeared among the top `leftover` winners, the total remainder sum
    would be strictly less than `W * leftover`, contradicting `rems.sum = W * leftover`. -/
private theorem winner_has_pos_rem {total : Nat} {ws : List Nat} (hW : ws.sum > 0)
    {p : Nat × Nat}
    (hp : p ∈ (sortBy remLe (rankedEntries total ws.sum ws)).take
      (total - (ws.map (fun w => (total * w) / ws.sum)).sum)) :
    p.2 > 0 := by
  let W := ws.sum
  let leftover := total - (ws.map (fun w => (total * w) / W)).sum
  let sorted := sortBy remLe (rankedEntries total W ws)
  cases Nat.eq_zero_or_pos p.2 with
  | inr hpos => exact hpos
  | inl hp0 =>
  have hpw : sorted.Pairwise (fun a b => b.2 ≤ a.2) := sortBy_rem_pairwise _
  have hperm : List.Perm sorted (rankedEntries total W ws) := sortBy_perm _ _
  obtain ⟨k, hk_lt, hk_eq⟩ := List.getElem_of_mem hp
  have hk_take_len : (sorted.take leftover).length ≤ leftover := List.length_take_le _ _
  have hk_left : k < leftover := Nat.lt_of_lt_of_le hk_lt hk_take_len
  have hk_sorted : k < sorted.length := by
    have : (sorted.take leftover).length ≤ sorted.length := by
      rw [List.length_take]
      exact Nat.min_le_right _ _
    exact Nat.lt_of_lt_of_le hk_lt this
  have hpk : sorted[k] = p := by
    simpa [List.getElem_take] using hk_eq
  have hsplit : sorted = sorted.take k ++ sorted.drop k := (List.take_append_drop k sorted).symm
  have hsum_split :
      (sorted.map Prod.snd).sum =
        ((sorted.take k).map Prod.snd).sum + ((sorted.drop k).map Prod.snd).sum := by
    conv => lhs; rw [hsplit]
    rw [List.map_append, sum_append]
  have hdrop_eq : sorted.drop k = p :: sorted.drop (k + 1) := by
    rw [List.drop_eq_getElem_cons hk_sorted, hpk]
  have hdrop_pw : (p :: sorted.drop (k + 1)).Pairwise (fun a b => b.2 ≤ a.2) := by
    rw [← hdrop_eq]
    exact hpw.sublist (List.drop_sublist k sorted)
  have hdrop_zero : ((sorted.drop k).map Prod.snd).sum = 0 := by
    rw [hdrop_eq]
    exact zero_rem_tail_sum hdrop_pw hp0
  have hall_lt : ∀ q ∈ sorted.take k, q.2 < W := by
    intro q hq
    have hq_sorted : q ∈ sorted := List.mem_of_mem_take hq
    have hq_ranked : q ∈ rankedEntries total W ws := hperm.subset hq_sorted
    simp only [rankedEntries, List.mem_map] at hq_ranked
    rcases hq_ranked with ⟨_, _, rfl⟩
    exact Nat.mod_lt _ hW
  have htake_bound : ((sorted.take k).map Prod.snd).sum ≤ (W - 1) * k := by
    have h1 := sum_snd_le_of_lt W hW (sorted.take k) hall_lt
    have hlen_k : (sorted.take k).length = k := List.length_take_of_le (Nat.le_of_lt hk_sorted)
    simpa [hlen_k] using h1
  have hsum_sorted : (sorted.map Prod.snd).sum = W * leftover := by
    have h1 : (sorted.map Prod.snd).sum = ((rankedEntries total W ws).map Prod.snd).sum :=
      perm_sum_eq (hperm.map Prod.snd)
    rw [h1, rankedEntries_rem_sum]
    have hid := sum_div_add_mod total W ws
    have hmul_sub : W * leftover = total * W - W * (ws.map (fun w => (total * w) / W)).sum := by
      dsimp only [leftover]
      rw [Nat.mul_sub_left_distrib, Nat.mul_comm W total]
    dsimp only [W] at hid hmul_sub ⊢
    omega
  have hk_mul : (W - 1) * k ≤ W * k := Nat.mul_le_mul_right k (Nat.sub_le W 1)
  have hlt_mul : W * k < W * leftover := Nat.mul_lt_mul_of_pos_left hk_left hW
  omega

/-! ## Main Verified Theorems -/

/-- Theorem 1: Output length always matches the number of weight buckets. -/
theorem allocateCents_length (total : Nat) (ws : List Nat) :
    (allocateCents total ws).length = ws.length := by
  unfold allocateCents
  dsimp only
  split <;> simp [withIndices_length]

/-- Theorem 2 (Exact Penny Conservation): When weights sum to > 0, allocations sum to exact `total`. -/
theorem allocateCents_sum (total : Nat) (ws : List Nat) (hW : ws.sum > 0) :
    (allocateCents total ws).sum = total := by
  unfold allocateCents
  dsimp only
  have hne : (ws.sum == 0) = false := by simp; omega
  simp only [hne, Bool.false_eq_true, ↓reduceIte]
  let W := ws.sum
  let floors := ws.map (fun w => (total * w) / W)
  let leftover := total - floors.sum
  let ranked := sortBy remLe (rankedEntries total W ws)
  let winners := (ranked.take leftover).map Prod.fst
  change ((withIndices 0 ws).map (fun p => (total * p.2) / W + (if p.1 ∈ winners then 1 else 0))).sum = total
  rw [sum_map_add, sum_map_withIndices_snd 0 ws (fun w => (total * w) / W)]
  have hperm : List.Perm ranked (rankedEntries total W ws) := sortBy_perm _ _
  have hnodup_ranked : (ranked.map Prod.fst).Nodup :=
    (hperm.map Prod.fst).nodup_iff.mpr (rankedEntries_fst_nodup total W ws)
  have hnodup_winners : winners.Nodup := by
    have : winners = (ranked.map Prod.fst).take leftover := by simp [winners, List.map_take]
    rw [this]
    exact nodup_take leftover hnodup_ranked
  have hbounds : ∀ k ∈ winners, 0 ≤ k ∧ k < 0 + ws.length := by
    intro k hk
    simp only [winners, List.mem_map] at hk
    rcases hk with ⟨q, hq, rfl⟩
    have hq_ranked : q ∈ rankedEntries total W ws := hperm.subset (List.mem_of_mem_take hq)
    simp only [rankedEntries, List.mem_map] at hq_ranked
    rcases hq_ranked with ⟨p, hp_filt, rfl⟩
    simpa using mem_withIndices_bounds (List.mem_filter.mp hp_filt).1
  rw [sum_indicators_nodup 0 ws winners hnodup_winners hbounds]
  have hle : leftover ≤ ranked.length := by
    rw [hperm.length_eq]
    exact leftover_le_ranked_length total ws hW
  have hwin_len : winners.length = leftover := by
    dsimp only [winners]
    rw [List.length_map, List.length_take_of_le hle]
  rw [hwin_len]
  have hfl := sum_floors_le total ws hW
  dsimp only [leftover, floors, W]
  omega

/-- Theorem 3 (Hamilton Quota Lower Bound): Every bucket receives at least `⌊total * wᵢ / W⌋`. -/
theorem allocateCents_quota_floor (total : Nat) (ws : List Nat) (hW : ws.sum > 0)
    (i : Nat) (hi : i < ws.length) :
    (total * ws[i]) / ws.sum ≤
      (allocateCents total ws)[i]'(by rw [allocateCents_length]; exact hi) := by
  unfold allocateCents
  dsimp only
  have hne : (ws.sum == 0) = false := by simp; omega
  simp only [hne, Bool.false_eq_true, ↓reduceIte, List.getElem_map]
  rw [withIndices_getElem]
  simp

/-- Theorem 4 (Strict Hamilton Quota Upper Bound): Every bucket receives at most
    `⌈total * wᵢ / W⌉ = (total * wᵢ + W - 1) / W`. Exact multiples never gain a stray penny. -/
theorem allocateCents_quota_ceil (total : Nat) (ws : List Nat) (hW : ws.sum > 0)
    (i : Nat) (hi : i < ws.length) :
    (allocateCents total ws)[i]'(by rw [allocateCents_length]; exact hi) ≤
      (total * ws[i] + ws.sum - 1) / ws.sum := by
  unfold allocateCents
  dsimp only
  have hne : (ws.sum == 0) = false := by simp; omega
  simp only [hne, Bool.false_eq_true, ↓reduceIte, List.getElem_map]
  rw [withIndices_getElem]
  simp only [Nat.zero_add]
  let W := ws.sum
  let w := ws[i]
  let leftover := total - (ws.map (fun w => (total * w) / W)).sum
  let ranked := sortBy remLe (rankedEntries total W ws)
  let winners := (ranked.take leftover).map Prod.fst
  change (total * w) / W + (if i ∈ winners then 1 else 0) ≤ (total * w + W - 1) / W
  by_cases hwin : i ∈ winners
  · simp only [hwin, ↓reduceIte]
    simp only [winners, List.mem_map] at hwin
    rcases hwin with ⟨q, hq_take, hq_fst⟩
    have hq_pos : q.2 > 0 := winner_has_pos_rem hW hq_take
    have hperm : List.Perm ranked (rankedEntries total W ws) := sortBy_perm _ _
    have hq_ranked : q ∈ rankedEntries total W ws := hperm.subset (List.mem_of_mem_take hq_take)
    simp only [rankedEntries, List.mem_map, List.mem_filter] at hq_ranked
    rcases hq_ranked with ⟨p, ⟨hp_mem, _⟩, rfl⟩
    have ⟨_, hp_val⟩ := mem_withIndices_getElem hp_mem
    have hpw : p.2 = w := by
      have hsub : p.1 - 0 = i := by
        dsimp only at hq_fst
        omega
      simpa [hsub, w] using hp_val.symm
    have hmod_pos : (total * w) % W > 0 := by simpa [hpw] using hq_pos
    have hdm : W * ((total * w) / W) + (total * w) % W = total * w := Nat.div_add_mod (total * w) W
    have hge : ((total * w) / W + 1) * W ≤ total * w + W - 1 := by
      rw [Nat.add_mul, Nat.one_mul, Nat.mul_comm ((total * w) / W) W]
      omega
    exact (Nat.le_div_iff_mul_le hW).mpr hge
  · simp only [hwin, ↓reduceIte, Nat.add_zero]
    exact (Nat.le_div_iff_mul_le hW).mpr
      (Nat.le_trans (Nat.div_mul_le_self (total * w) W) (by omega))

/-- Theorem 5 (Zero-Weight Safety): A bucket with weight 0 always receives 0 cents. -/
theorem allocateCents_zero_weight (total : Nat) (ws : List Nat)
    (i : Nat) (hi : i < ws.length) (hw0 : ws[i] = 0) :
    (allocateCents total ws)[i]'(by rw [allocateCents_length]; exact hi) = 0 := by
  by_cases hW : ws.sum = 0
  · unfold allocateCents
    simp [hW]
  · have hWpos : ws.sum > 0 := by omega
    have hceil := allocateCents_quota_ceil total ws hWpos i hi
    rw [hw0, Nat.mul_zero, Nat.zero_add] at hceil
    have hdiv0 : (ws.sum - 1) / ws.sum = 0 := Nat.div_eq_of_lt (by omega)
    omega

/-! ## Multi-Item Receipt & Full Bill Conservation -/

/-- Elementwise sum of two equal-length cent vectors. -/
def addVec : List Nat → List Nat → List Nat
  | a :: as, b :: bs => (a + b) :: addVec as bs
  | _, _ => []

private theorem addVec_length (xs ys : List Nat) (h : xs.length = ys.length) :
    (addVec xs ys).length = xs.length := by
  induction xs generalizing ys with
  | nil => cases ys <;> simp [addVec] at h ⊢
  | cons x xs ih =>
    cases ys with
    | nil => simp at h
    | cons y ys =>
      simp only [List.length_cons] at h
      simp [addVec, ih ys (by omega)]

private theorem addVec_sum (xs ys : List Nat) (h : xs.length = ys.length) :
    (addVec xs ys).sum = xs.sum + ys.sum := by
  induction xs generalizing ys with
  | nil => cases ys <;> simp [addVec] at h ⊢
  | cons x xs ih =>
    cases ys with
    | nil => simp at h
    | cons y ys =>
      simp only [List.length_cons] at h
      simp only [addVec, List.sum_cons, ih ys (by omega)]
      omega

/-- Accumulate each person's item subtotals across a list of `(priceCents, shareWeights)` items. -/
def accumulateItems (n : Nat) : List (Nat × List Nat) → List Nat
  | [] => List.replicate n 0
  | (price, shares) :: rest => addVec (allocateCents price shares) (accumulateItems n rest)

theorem accumulateItems_length (n : Nat) (items : List (Nat × List Nat))
    (hlen : ∀ it ∈ items, it.2.length = n) :
    (accumulateItems n items).length = n := by
  induction items with
  | nil => simp [accumulateItems]
  | cons it rest ih =>
    rcases it with ⟨price, shares⟩
    have h1 : shares.length = n := hlen (price, shares) (List.mem_cons_self _ _)
    have hrest : (accumulateItems n rest).length = n :=
      ih (fun x hx => hlen x (List.mem_cons_of_mem _ hx))
    simp only [accumulateItems]
    rw [addVec_length _ _ (by rw [allocateCents_length, h1, hrest]), allocateCents_length, h1]

/-- Sum of all people's item subtotals equals the exact receipt subtotal when every item is assigned. -/
theorem accumulateItems_sum (n : Nat) (items : List (Nat × List Nat))
    (hlen : ∀ it ∈ items, it.2.length = n)
    (hassigned : ∀ it ∈ items, it.2.sum > 0) :
    (accumulateItems n items).sum = (items.map Prod.fst).sum := by
  induction items with
  | nil =>
    have hrep : (List.replicate n 0).sum = 0 := by
      induction n with | zero => rfl | succ k ih => simp [List.replicate_succ, ih]
    simp [accumulateItems, hrep]
  | cons it rest ih =>
    rcases it with ⟨price, shares⟩
    have h1 : shares.length = n := hlen (price, shares) (List.mem_cons_self _ _)
    have hpos : shares.sum > 0 := hassigned (price, shares) (List.mem_cons_self _ _)
    have hrest_len : (accumulateItems n rest).length = n :=
      accumulateItems_length n rest (fun x hx => hlen x (List.mem_cons_of_mem _ hx))
    simp only [accumulateItems, List.map_cons, List.sum_cons]
    rw [addVec_sum _ _ (by rw [allocateCents_length, h1, hrest_len])]
    rw [allocateCents_sum price shares hpos]
    rw [ih (fun x hx => hlen x (List.mem_cons_of_mem _ hx))
      (fun x hx => hassigned x (List.mem_cons_of_mem _ hx))]

/-- Theorem 6 (No Over-Discounting): When `discount ≤ subtotal` and discounts are split
    proportionally to `personItems`, no person's discount ever exceeds their item subtotal. -/
theorem proportionalDiscount_le_items (discount : Nat) (personItems : List Nat)
    (hsub : personItems.sum > 0) (hdisc : discount ≤ personItems.sum)
    (i : Nat) (hi : i < personItems.length) :
    (allocateCents discount personItems)[i]'(by rw [allocateCents_length]; exact hi) ≤
      personItems[i] := by
  have hceil := allocateCents_quota_ceil discount personItems hsub i hi
  have hmul : discount * personItems[i] ≤ personItems.sum * personItems[i] :=
    Nat.mul_le_mul_right _ hdisc
  have hnum : discount * personItems[i] + personItems.sum - 1 <
      (personItems[i] + 1) * personItems.sum := by
    rw [Nat.add_mul, Nat.one_mul, Nat.mul_comm personItems[i] personItems.sum]
    omega
  have hdiv : (discount * personItems[i] + personItems.sum - 1) / personItems.sum <
      personItems[i] + 1 :=
    (Nat.div_lt_iff_lt_mul hsub).mpr hnum
  omega

/-- Elementwise subtraction of two equal-length cent vectors (safe when `ys[i] ≤ xs[i]`). -/
def subVec : List Nat → List Nat → List Nat
  | a :: as, b :: bs => (a - b) :: subVec as bs
  | _, _ => []

private theorem subVec_length (xs ys : List Nat) (h : xs.length = ys.length) :
    (subVec xs ys).length = xs.length := by
  induction xs generalizing ys with
  | nil => cases ys <;> simp [subVec] at h ⊢
  | cons x xs ih =>
    cases ys with
    | nil => simp at h
    | cons y ys =>
      simp only [List.length_cons] at h
      simp [subVec, ih ys (by omega)]

private theorem sum_le_of_pointwise (xs ys : List Nat) (hlen : xs.length = ys.length)
    (hle : ∀ (i : Nat) (hi : i < xs.length), ys[i]'(by omega) ≤ xs[i]) :
    ys.sum ≤ xs.sum := by
  induction xs generalizing ys with
  | nil => cases ys <;> simp at hlen ⊢
  | cons a as ih =>
    cases ys with
    | nil => simp at hlen
    | cons b bs =>
      simp only [List.length_cons] at hlen
      have hab : b ≤ a := hle 0 (by simp)
      have htail := ih bs (by omega) (fun j hj => hle (j + 1) (Nat.succ_lt_succ hj))
      simp only [List.sum_cons]
      omega

private theorem subVec_sum (xs ys : List Nat) (hlen : xs.length = ys.length)
    (hle : ∀ (i : Nat) (hi : i < xs.length), ys[i]'(by omega) ≤ xs[i]) :
    (subVec xs ys).sum = xs.sum - ys.sum := by
  induction xs generalizing ys with
  | nil => cases ys <;> simp [subVec] at hlen ⊢
  | cons x xs ih =>
    cases ys with
    | nil => simp at hlen
    | cons y ys =>
      simp only [List.length_cons] at hlen
      have h0 : y ≤ x := hle 0 (by simp)
      have hrest_le : ∀ (i : Nat) (hi : i < xs.length), ys[i]'(by omega) ≤ xs[i] := by
        intro i hi
        exact hle (i + 1) (Nat.succ_lt_succ hi)
      have hsum_le : ys.sum ≤ xs.sum := sum_le_of_pointwise xs ys (by omega) hrest_le
      simp only [subVec, List.sum_cons]
      rw [ih ys (by omega) hrest_le]
      omega

/-- Complete per-person total vector under proportional extras splitting. -/
def proportionalBillTotals (n : Nat) (items : List (Nat × List Nat))
    (discount tax tip fee : Nat) : List Nat :=
  let personItems := accumulateItems n items
  let personDiscount := allocateCents discount personItems
  let personTax := allocateCents tax personItems
  let personTip := allocateCents tip personItems
  let personFee := allocateCents fee personItems
  addVec (addVec (addVec (subVec personItems personDiscount) personTax) personTip) personFee

/-- Theorem 7 (Full Bill Conservation): Across any fully-assigned multi-item receipt with
    positive subtotal and `discount ≤ subtotal`, the sum of every person's final bill equals
    `(subtotal - discount) + tax + tip + fee` to the exact penny. -/
theorem proportionalBill_conserves_total (n : Nat) (items : List (Nat × List Nat))
    (discount tax tip fee : Nat)
    (hlen : ∀ it ∈ items, it.2.length = n)
    (hassigned : ∀ it ∈ items, it.2.sum > 0)
    (hsub_pos : (items.map Prod.fst).sum > 0)
    (hdisc : discount ≤ (items.map Prod.fst).sum) :
    (proportionalBillTotals n items discount tax tip fee).sum =
      ((items.map Prod.fst).sum - discount) + tax + tip + fee := by
  unfold proportionalBillTotals
  dsimp only
  let personItems := accumulateItems n items
  have hpi_len : personItems.length = n := accumulateItems_length n items hlen
  have hpi_sum : personItems.sum = (items.map Prod.fst).sum :=
    accumulateItems_sum n items hlen hassigned
  have hpi_pos : personItems.sum > 0 := by omega
  have hdisc_le : discount ≤ personItems.sum := by omega
  let pDisc := allocateCents discount personItems
  let pTax := allocateCents tax personItems
  let pTip := allocateCents tip personItems
  let pFee := allocateCents fee personItems
  have hd_len : pDisc.length = n := by rw [allocateCents_length, hpi_len]
  have htx_len : pTax.length = n := by rw [allocateCents_length, hpi_len]
  have htp_len : pTip.length = n := by rw [allocateCents_length, hpi_len]
  have hf_len : pFee.length = n := by rw [allocateCents_length, hpi_len]
  have hsub_len : (subVec personItems pDisc).length = n := by
    rw [subVec_length _ _ (by omega), hpi_len]
  have h1_len : (addVec (subVec personItems pDisc) pTax).length = n := by
    rw [addVec_length _ _ (by omega), hsub_len]
  have h2_len : (addVec (addVec (subVec personItems pDisc) pTax) pTip).length = n := by
    rw [addVec_length _ _ (by omega), h1_len]
  change (addVec (addVec (addVec (subVec personItems pDisc) pTax) pTip) pFee).sum =
    ((items.map Prod.fst).sum - discount) + tax + tip + fee
  rw [addVec_sum _ _ (h2_len.trans hf_len.symm),
    addVec_sum _ _ (h1_len.trans htp_len.symm),
    addVec_sum _ _ (hsub_len.trans htx_len.symm)]
  rw [subVec_sum _ _ (hpi_len.trans hd_len.symm)
    (fun i hi => proportionalDiscount_le_items discount personItems hpi_pos hdisc_le i hi)]
  rw [allocateCents_sum discount personItems hpi_pos]
  rw [allocateCents_sum tax personItems hpi_pos]
  rw [allocateCents_sum tip personItems hpi_pos]
  rw [allocateCents_sum fee personItems hpi_pos]
  rw [hpi_sum]

end BillSplitter
