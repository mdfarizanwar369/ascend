import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FoodLogClient } from "./FoodLogClient";

const api = vi.hoisted(() => ({
  lookupFoodBarcode: vi.fn(),
  readFoodNutritionLabel: vi.fn(),
  saveFoodBarcodeLabel: vi.fn(),
  estimateFoodFromDataUrl: vi.fn(),
  estimateFoodFromText: vi.fn(),
  getFoodLogs: vi.fn(),
  getFoodAiAllowance: vi.fn(),
  getMe: vi.fn(),
  getMyNutritionTargets: vi.fn(),
  getWeightLogs: vi.fn(),
  saveFoodLog: vi.fn(),
  deleteFoodLog: vi.fn(),
  uploadFoodPhotoDataUrl: vi.fn()
}));

const speech = vi.hoisted(() => ({
  getMealSpeechAvailability: vi.fn(),
  startMealSpeechRecognition: vi.fn(),
  stopMealSpeechRecognition: vi.fn(),
  cancelMealSpeechRecognition: vi.fn()
}));

const foodShare = vi.hoisted(() => ({
  renderFoodShareCard: vi.fn(),
  shareAscendImage: vi.fn()
}));

vi.mock("@/lib/ascendApi", () => ({
  lookupFoodBarcode: api.lookupFoodBarcode,
  readFoodNutritionLabel: api.readFoodNutritionLabel,
  saveFoodBarcodeLabel: api.saveFoodBarcodeLabel,
  estimateFoodFromDataUrl: api.estimateFoodFromDataUrl,
  estimateFoodFromText: api.estimateFoodFromText,
  deleteFoodLog: api.deleteFoodLog,
  getFoodAiAllowance: api.getFoodAiAllowance,
  getFoodLogs: api.getFoodLogs,
  getMe: api.getMe,
  getMyNutritionTargets: api.getMyNutritionTargets,
  getWeightLogs: api.getWeightLogs,
  saveFoodLog: api.saveFoodLog,
  uploadFoodPhotoDataUrl: api.uploadFoodPhotoDataUrl
}));

vi.mock("@/lib/mealSpeech", () => ({
  cancelMealSpeechRecognition: speech.cancelMealSpeechRecognition,
  getMealSpeechAvailability: speech.getMealSpeechAvailability,
  isMealSpeechCancellation: (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && (error as { code: string }).code === "cancelled"),
  isMealSpeechPotentiallyAvailable: () => true,
  mealSpeechErrorMessage: (error: unknown) => error instanceof Error ? error.message : "Voice entry failed.",
  startMealSpeechRecognition: speech.startMealSpeechRecognition,
  stopMealSpeechRecognition: speech.stopMealSpeechRecognition
}));

vi.mock("@/lib/nativeImagePicker", () => ({ pickNativeImage: vi.fn() }));
vi.mock("@/lib/foodLabelOcr", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/foodLabelOcr")>(),
  prepareFoodLabelPhoto: vi.fn(async (_file: File, crop?: unknown) => crop ? "data:image/jpeg;base64,/9j/AA==" : "data:image/jpeg;base64,/9j/"),
}));
vi.mock("@/lib/foodShareCard", () => ({ renderFoodShareCard: foodShare.renderFoodShareCard }));
vi.mock("@/lib/ascendStoryShare", () => ({ shareAscendImage: foodShare.shareAscendImage }));
vi.mock("@/lib/dataSync", () => ({ forgetDashboardRecord: vi.fn(), rememberSavedFoodLog: vi.fn() }));
vi.mock("@/lib/installAscend", () => ({ markInstallEligible: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ back: vi.fn(), push: vi.fn() }) }));

beforeEach(() => {
  vi.clearAllMocks();
  speech.startMealSpeechRecognition.mockReset();
  api.getFoodLogs.mockResolvedValue({ foodLogs: [], nextOffset: null });
  api.getFoodAiAllowance.mockResolvedValue({ allowance: null });
  api.getMe.mockResolvedValue({ user: { id: "member-1", goal_type: "fat_loss" } });
  api.getMyNutritionTargets.mockResolvedValue({ targets: null });
  api.getWeightLogs.mockResolvedValue({ weightLogs: [] });
  api.saveFoodLog.mockResolvedValue({
    foodLog: {
      id: "meal-1",
      image_s3_key: null,
      meal_type: "lunch",
      estimated_food_name: "Chicken rice",
      calories: 325,
      protein_g: 7,
      carbs_g: 71,
      fat_g: 1
    }
  });
  api.uploadFoodPhotoDataUrl.mockResolvedValue({ key: "food/member-1/photo.jpg" });
  foodShare.renderFoodShareCard.mockResolvedValue(new Blob(["card"], { type: "image/png" }));
  foodShare.shareAscendImage.mockResolvedValue("web-share");
  api.estimateFoodFromText.mockResolvedValue({
    estimate: {
      foodName: "Chicken rice and teh tarik",
      confidence: 0.88,
      calories: 760,
      proteinG: 34,
      carbsG: 105,
      fatG: 22,
      notes: "Estimated from the meal description."
    },
    allowance: null
  });
  speech.getMealSpeechAvailability.mockResolvedValue({ available: true, source: "browser" });
  speech.stopMealSpeechRecognition.mockResolvedValue(undefined);
  speech.cancelMealSpeechRecognition.mockResolvedValue(undefined);
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("owner barcode pilot", () => {
  it("keeps the usual food capture options for members", async () => {
    render(<FoodLogClient />);
    expect(await screen.findByRole("button", { name: "Take photo" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Type meal" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Scan barcode" })).not.toBeInTheDocument();
  });

  it("scales verified product data and saves it through the existing review flow", async () => {
    api.getMe.mockResolvedValue({ user: { id: "owner-1", is_platform_owner: true } });
    api.lookupFoodBarcode.mockResolvedValue({
      status: "found",
      product: {
        barcode: "9556001317254", name: "Test malt drink", brand: null, unit: "g", servingAmount: 30,
        per100: { calories: 400, proteinG: 10, carbsG: 70, fatG: 9 }
      }
    });
    render(<FoodLogClient />);
    fireEvent.click(await screen.findByRole("button", { name: "Scan barcode" }));
    fireEvent.change(screen.getByLabelText("Barcode numbers"), { target: { value: "9556001317254" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    expect(await screen.findByRole("link", { name: "Open Food Facts" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Amount consumed (g)"), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: "Review meal" }));
    expect(api.saveFoodLog).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save meal" }));
    await waitFor(() => expect(api.saveFoodLog).toHaveBeenCalledWith(expect.objectContaining({
      estimatedFoodName: "Test malt drink", calories: 200, proteinG: 5, carbsG: 35, fatG: 4.5, aiEstimateRaw: undefined
    })));
  });

  it("lets the owner continue with photo or text after an incomplete match", async () => {
    api.getMe.mockResolvedValue({ user: { id: "owner-1", is_platform_owner: true } });
    api.lookupFoodBarcode.mockResolvedValue({ status: "incomplete" });
    render(<FoodLogClient />);
    fireEvent.click(await screen.findByRole("button", { name: "Scan barcode" }));
    fireEvent.change(screen.getByLabelText("Barcode numbers"), { target: { value: "9556001317254" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    expect(await screen.findByText(/missing usable nutrition data/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Scan nutrition label" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Take photo" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Type meal" }));
    expect(screen.getByLabelText("What did you eat?")).toBeVisible();
    expect(screen.queryByRole("region", { name: "Food barcode scanner" })).not.toBeInTheDocument();
  });

  it("lets the owner confirm label values and keeps the same product available on the next scan", async () => {
    const label = { barcode: "9556001317254", name: "Owner pilot snack", basisAmount: 1, basisUnit: "serving",
      nutrition: { calories: 180, proteinG: 3, carbsG: 28, fatG: 6 } };
    api.getMe.mockResolvedValue({ user: { id: "owner-1", is_platform_owner: true } });
    api.lookupFoodBarcode.mockResolvedValueOnce({ status: "not_found" }).mockResolvedValueOnce({ status: "saved_label", label });
    api.saveFoodBarcodeLabel.mockResolvedValue({ label });
    render(<FoodLogClient />);
    async function scan() {
      fireEvent.click(await screen.findByRole("button", { name: /^Scan barcode$/ }));
      fireEvent.change(screen.getByLabelText("Barcode numbers"), { target: { value: label.barcode } });
      fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    }
    await scan();
    fireEvent.click(await screen.findByRole("button", { name: "Enter label numbers" }));
    fireEvent.change(screen.getByLabelText("Product name"), { target: { value: label.name } });
    fireEvent.change(screen.getByLabelText("Numbers are per"), { target: { value: "serving" } });
    fireEvent.change(screen.getByLabelText("Label calories (kcal)"), { target: { value: "180" } });
    fireEvent.change(screen.getByLabelText("Label protein (g)"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Label carbs (g)"), { target: { value: "28" } });
    expect(screen.getByRole("button", { name: "Confirm and save label" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Label fat (g)"), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm and save label" }));
    expect(await screen.findByText("Nutrition label saved for next time.")).toBeVisible();
    expect(api.saveFoodBarcodeLabel).toHaveBeenCalledWith(label, expect.any(AbortSignal));
    expect(api.saveFoodLog).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Close barcode scanner" }));
    await scan();
    expect(await screen.findByText("From your saved nutrition label.")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Amount consumed (servings)"), { target: { value: "0.5" } });
    expect(screen.getByText(/90 kcal.*1.5 g protein/)).toBeVisible();
  });

  it("automatically zooms in on a small panel and only saves the values the owner confirms", async () => {
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = () => "blob:label-photo";
      static revokeObjectURL = () => undefined;
    });
    const label = { barcode: "9556001317254", name: "Pilot bread", basisAmount: 63, basisUnit: "g",
      nutrition: { calories: 179, proteinG: 5.8, carbsG: 33.1, fatG: 2.3 } };
    api.getMe.mockResolvedValue({ user: { id: "owner-1", is_platform_owner: true } });
    api.lookupFoodBarcode.mockResolvedValue({ status: "incomplete", productName: label.name });
    const reading = { basisAmount: label.basisAmount, basisUnit: label.basisUnit, ...label.nutrition, asPrepared: false };
    api.readFoodNutritionLabel
      .mockResolvedValueOnce({ reading: { ...reading, calories: 173, panelBox: [300, 300, 500, 550] } })
      .mockResolvedValueOnce({ reading });
    api.saveFoodBarcodeLabel.mockResolvedValue({ label });
    render(<FoodLogClient />);
    fireEvent.click(await screen.findByRole("button", { name: /^Scan barcode$/ }));
    fireEvent.change(screen.getByLabelText("Barcode numbers"), { target: { value: label.barcode } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    const scan = await screen.findByRole("button", { name: "Scan nutrition label" });
    expect(scan).toHaveAccessibleDescription(/AI provider.*automatically/);
    fireEvent.click(scan);
    expect(api.readFoodNutritionLabel).not.toHaveBeenCalled();

    const photo = new File(["test"], "label.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText(/^Nutrition label photo$/), { target: { files: [photo] } });
    await screen.findByText(/Check Zoe’s reading/);
    expect(api.readFoodNutritionLabel).toHaveBeenCalledTimes(2);
    expect(api.readFoodNutritionLabel).toHaveBeenNthCalledWith(1, "data:image/jpeg;base64,/9j/", expect.any(AbortSignal), { findPanel: true });
    expect(api.readFoodNutritionLabel).toHaveBeenNthCalledWith(2, "data:image/jpeg;base64,/9j/AA==", expect.any(AbortSignal), { cropped: true });
    expect(screen.getByAltText("Cropped nutrition panel")).toBeVisible();
    expect(screen.getByLabelText("Label calories (kcal)")).toHaveValue("179");
    expect(api.saveFoodBarcodeLabel).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Label fat (g)"), { target: { value: "2.4" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm and save label" }));
    await screen.findByText("Nutrition label saved for next time.");
    expect(api.saveFoodBarcodeLabel).toHaveBeenCalledWith(
      { ...label, nutrition: { ...label.nutrition, fatG: 2.4 } }, expect.any(AbortSignal)
    );
  });

  it("shows conflicting servings and fills a whole draft from the owner's choice before saving", async () => {
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = () => "blob:label-photo";
      static revokeObjectURL = () => undefined;
    });
    const full = { basisAmount: 100, basisUnit: "g", calories: 634, proteinG: 24.6, carbsG: 25.6, fatG: 48.1, asPrepared: false };
    const cropped = { basisAmount: 32, basisUnit: "g", calories: 203, proteinG: 7.9, carbsG: 8.2, fatG: 15.4, asPrepared: false };
    const label = { barcode: "9551023100006", name: "Peanut butter", basisAmount: 32, basisUnit: "g",
      nutrition: { calories: 203, proteinG: 7.9, carbsG: 8.2, fatG: 15.5 } };
    api.getMe.mockResolvedValue({ user: { id: "owner-1", is_platform_owner: true } });
    api.lookupFoodBarcode.mockResolvedValue({ status: "incomplete", productName: label.name });
    api.readFoodNutritionLabel
      .mockResolvedValueOnce({ reading: { ...full, panelBox: [300, 300, 500, 550] } })
      .mockResolvedValueOnce({ reading: cropped });
    api.saveFoodBarcodeLabel.mockResolvedValue({ label });
    render(<FoodLogClient />);
    fireEvent.click(await screen.findByRole("button", { name: /^Scan barcode$/ }));
    fireEvent.change(screen.getByLabelText("Barcode numbers"), { target: { value: label.barcode } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    fireEvent.click(await screen.findByRole("button", { name: "Scan nutrition label" }));
    fireEvent.change(screen.getByLabelText(/^Nutrition label photo$/), {
      target: { files: [new File(["test"], "label.jpg", { type: "image/jpeg" })] }
    });

    const fullChoice = await screen.findByRole("radio", { name: "Per 100 g, Full photo" });
    const cropChoice = screen.getByRole("radio", { name: "Per 32 g, Zoomed photo" });
    expect(fullChoice).toHaveAccessibleDescription(/634 kcal.*24.6 g.*25.6 g.*48.1 g/);
    expect(cropChoice).toHaveAccessibleDescription(/203 kcal.*7.9 g.*8.2 g.*15.4 g/);
    expect(fullChoice).not.toBeChecked();
    expect(cropChoice).not.toBeChecked();
    const confirm = screen.getByRole("button", { name: "Confirm and save label" });
    expect(confirm).toBeDisabled();
    fireEvent.submit(screen.getByRole("form", { name: "Review nutrition label" }));
    expect(api.saveFoodBarcodeLabel).not.toHaveBeenCalled();

    fireEvent.click(fullChoice);
    expect(screen.getByLabelText("Label amount (g)")).toHaveValue("100");
    expect(screen.getByLabelText("Label carbs (g)")).toHaveValue("25.6");
    fireEvent.click(cropChoice);
    expect(screen.getByLabelText("Label amount (g)")).toHaveValue("32");
    expect(screen.getByLabelText("Label calories (kcal)")).toHaveValue("203");
    expect(screen.getByLabelText("Label protein (g)")).toHaveValue("7.9");
    expect(screen.getByLabelText("Label carbs (g)")).toHaveValue("8.2");
    expect(screen.getByLabelText("Label fat (g)")).toHaveValue("15.4");
    expect(api.saveFoodBarcodeLabel).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Label fat (g)"), { target: { value: "15.5" } });
    fireEvent.click(confirm);
    await screen.findByText("Nutrition label saved for next time.");
    expect(api.saveFoodBarcodeLabel).toHaveBeenCalledExactlyOnceWith(label, expect.any(AbortSignal));
    expect(api.saveFoodLog).not.toHaveBeenCalled();
  });
});

describe("iPhone meal actions", () => {
  it("opens a description ready to edit without consuming AI allowance", async () => {
    vi.stubGlobal("Capacitor", { getPlatform: () => "ios" });
    render(<FoodLogClient initialEntry="describe" />);
    expect(await screen.findByLabelText("What did you eat?")).toBeVisible();
    expect(api.estimateFoodFromText).not.toHaveBeenCalled();
  });

  it("saves a fully manual meal, retains the draft across a failure, then undoes only the saved ID", async () => {
    vi.stubGlobal("Capacitor", { getPlatform: () => "ios" });
    api.saveFoodLog.mockRejectedValueOnce(new Error("Network unavailable"));
    render(<FoodLogClient initialEntry="manual" />);
    const name = await screen.findByLabelText("Food name");
    expect(screen.getByRole("button", { name: "Save meal" })).toBeDisabled();
    fireEvent.change(name, { target: { value: "Lunch" } });
    fireEvent.change(screen.getByLabelText("Calories"), { target: { value: "325" } });
    const save = screen.getByRole("button", { name: "Save meal" });
    fireEvent.change(screen.getByLabelText("Protein"), { target: { value: "-1" } });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Protein"), { target: { value: "19.5" } });
    fireEvent.click(save);
    expect(name).toBeDisabled();
    expect(save).toBeDisabled();
    fireEvent.click(save);
    expect(await screen.findByRole("alert")).toHaveTextContent("Network unavailable");
    expect(name).toHaveValue("Lunch");
    expect(api.saveFoodLog).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Fuel updated")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Retry save" }));
    await screen.findByText("Fuel updated");
    expect(api.estimateFoodFromText).not.toHaveBeenCalled();
    expect(api.estimateFoodFromDataUrl).not.toHaveBeenCalled();
    expect(api.saveFoodLog).toHaveBeenLastCalledWith(expect.objectContaining({
      estimatedFoodName: "Lunch", calories: 325, proteinG: 19.5, wasEditedByUser: true, aiEstimateRaw: undefined
    }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await screen.findByText(/Meal undone/);
    expect(api.deleteFoodLog).toHaveBeenCalledWith("meal-1");
    expect(screen.queryByText("Fuel updated")).toBeNull();
  });
});

describe("Food Log voice entry", () => {
  it("replaces the transcript across ten consecutive voice meal sessions", async () => {
    const transcripts = [
      "chicken rice",
      "oats and honey",
      "banana and milk",
      "nasi lemak",
      "protein shake",
      "two eggs and toast",
      "sushi eight pieces",
      "beef noodles",
      "apple and yogurt",
      "laksa with boiled egg"
    ];
    for (const transcript of transcripts) {
      speech.startMealSpeechRecognition.mockResolvedValueOnce({
        transcript,
        confidence: 0.9,
        alternatives: [transcript],
        source: "browser"
      });
    }

    render(<FoodLogClient />);
    await screen.findByRole("button", { name: "Speak meal" });
    let description: HTMLElement | null = null;

    for (const [index, transcript] of transcripts.entries()) {
      fireEvent.click(screen.getByRole("button", { name: index === 0 ? "Speak meal" : "Speak again" }));
      description ??= await screen.findByLabelText("What did you eat?");
      await waitFor(() => expect(description).toHaveValue(transcript));
    }
    expect(speech.startMealSpeechRecognition).toHaveBeenCalledTimes(10);
    expect(screen.getByText("Voice is used only while listening. Ascend keeps the text, not the recording.")).toBeInTheDocument();

    fireEvent.change(description!, { target: { value: "laksa, boiled egg and tofu" } });
    fireEvent.click(screen.getByRole("button", { name: "Analyse meal" }));

    await waitFor(() => expect(api.estimateFoodFromText).toHaveBeenCalledWith("laksa, boiled egg and tofu"));
    expect(await screen.findByText("Chicken rice and teh tarik")).toBeInTheDocument();
  });

  it("keeps manual typing available when speech recognition is unavailable", async () => {
    speech.getMealSpeechAvailability.mockResolvedValue({ available: false, source: "none" });
    render(<FoodLogClient />);

    expect(await screen.findByRole("button", { name: "Type meal" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Speak meal" })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Type meal" }));
    expect(screen.getByLabelText("What did you eat?")).toBeInTheDocument();
  });

  it("shows a recoverable message when recognition fails", async () => {
    speech.startMealSpeechRecognition.mockRejectedValue(new Error("I did not catch that meal. Try again and speak naturally."));
    render(<FoodLogClient />);

    fireEvent.click(await screen.findByRole("button", { name: "Speak meal" }));
    expect(await screen.findByText("I did not catch that meal. Try again and speak naturally.")).toBeInTheDocument();
    expect(screen.getByLabelText("What did you eat?")).toHaveValue("");
  });

  it("restores every meal-entry control after speech recognition times out", async () => {
    speech.startMealSpeechRecognition.mockRejectedValue(
      Object.assign(new Error("Listening took too long. Nothing was saved, so you can try again or type the meal."), { code: "speech_timeout" })
    );
    render(<FoodLogClient />);

    fireEvent.click(await screen.findByRole("button", { name: "Speak meal" }));

    expect(await screen.findByText("Listening took too long. Nothing was saved, so you can try again or type the meal.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Speak meal" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Type meal" })).toBeEnabled();
    expect(screen.getByLabelText("What did you eat?")).toBeEnabled();
  });
});

describe("Food AI recovery", () => {
  it("shares the reviewed result and saved meal without another AI request", async () => {
    api.getMe.mockResolvedValueOnce({ user: { id: "owner-1", goal_type: "fat_loss", is_platform_owner: true } });
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:food-card-preview") });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });

    render(<FoodLogClient />);
    fireEvent.click(await screen.findByRole("button", { name: "Type meal" }));
    fireEvent.change(screen.getByLabelText("What did you eat?"), { target: { value: "chicken rice" } });
    fireEvent.click(screen.getByRole("button", { name: "Analyse meal" }));
    fireEvent.click(await screen.findByRole("button", { name: "Share result" }));

    await waitFor(() => expect(foodShare.renderFoodShareCard).toHaveBeenCalledWith({
      foodName: "Chicken rice and teh tarik", calories: 760, proteinG: 34, carbsG: 105, fatG: 22, imageUrl: null
    }, "post"));
    expect(await screen.findByRole("dialog", { name: "Meal share preview" })).toBeInTheDocument();
    expect(screen.getByText("Your reviewed meal estimate, ready to post.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Share image" }));
    await waitFor(() => expect(foodShare.shareAscendImage).toHaveBeenCalledWith(expect.any(Blob), expect.objectContaining({ filePrefix: "ascend-food-snap" })));
    fireEvent.click(screen.getByRole("button", { name: "Close share preview" }));

    fireEvent.click(screen.getByRole("button", { name: "Save meal" }));
    fireEvent.click(await screen.findByRole("button", { name: "Share meal" }));
    await waitFor(() => expect(foodShare.renderFoodShareCard).toHaveBeenLastCalledWith({
      foodName: "Chicken rice and teh tarik", calories: 760, proteinG: 34, carbsG: 105, fatG: 22, imageUrl: null
    }, "post"));
    expect(api.estimateFoodFromText).toHaveBeenCalledTimes(1);
  });

  it("keeps the share control in the owner pilot for now", async () => {
    render(<FoodLogClient />);
    fireEvent.click(await screen.findByRole("button", { name: "Type meal" }));
    fireEvent.change(screen.getByLabelText("What did you eat?"), { target: { value: "chicken rice" } });
    fireEvent.click(screen.getByRole("button", { name: "Analyse meal" }));
    expect(await screen.findByRole("button", { name: "Save meal" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Share result" })).not.toBeInTheDocument();
  });

  it("preserves the reminder meal category through review and saving", async () => {
    render(<FoodLogClient initialMeal="breakfast" />);
    fireEvent.click(await screen.findByRole("button", { name: "Type meal" }));
    fireEvent.change(screen.getByLabelText("What did you eat?"), { target: { value: "two boiled eggs" } });
    fireEvent.click(screen.getByRole("button", { name: "Analyse meal" }));
    expect(await screen.findByLabelText("Meal category")).toHaveValue("breakfast");
    fireEvent.click(screen.getByRole("button", { name: "Save meal" }));
    await waitFor(() => expect(api.saveFoodLog).toHaveBeenCalledWith(expect.objectContaining({ mealType: "breakfast" })));
  });
  it("explains a sharing refusal and links to privacy without retrying or saving a meal", async () => {
    api.estimateFoodFromText.mockRejectedValueOnce(new Error("AI data sharing is off. Open Profile → AI privacy to review and allow sharing. If you are coaching a client, they must also allow sharing of their data."));
    render(<FoodLogClient />);
    fireEvent.click(await screen.findByRole("button", { name: "Type meal" }));
    fireEvent.change(screen.getByLabelText("What did you eat?"), { target: { value: "two boiled eggs" } });
    fireEvent.click(screen.getByRole("button", { name: "Analyse meal" }));

    expect(await screen.findByRole("link", { name: "Open AI privacy" })).toHaveAttribute("href", "/ai-privacy");
    expect(screen.getByText("AI data sharing is off. Open AI privacy to review your choice. You can still enter this meal manually.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try AI again" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Detected foods")).toHaveValue("two boiled eggs");
    expect(screen.getByRole("button", { name: "Save meal" })).toBeDisabled();
    expect(api.estimateFoodFromText).toHaveBeenCalledTimes(1);
    expect(api.saveFoodLog).not.toHaveBeenCalled();
  });

  it("keeps retry available for a temporary provider failure", async () => {
    api.estimateFoodFromText.mockRejectedValueOnce(new Error("Food AI estimate is temporarily unavailable."));
    render(<FoodLogClient />);
    fireEvent.click(await screen.findByRole("button", { name: "Type meal" }));
    fireEvent.change(screen.getByLabelText("What did you eat?"), { target: { value: "two boiled eggs" } });
    fireEvent.click(screen.getByRole("button", { name: "Analyse meal" }));

    expect(await screen.findByRole("button", { name: "Try AI again" })).toBeEnabled();
    expect(screen.queryByRole("link", { name: "Open AI privacy" })).not.toBeInTheDocument();
  });

  it("does not call an unrecognized photo a meal or present zero as an AI estimate", async () => {
    api.estimateFoodFromText.mockRejectedValueOnce(new Error("Zoe couldn't identify food in this photo. Try a closer photo with the product name visible, or enter the food manually."));
    render(<FoodLogClient />);
    fireEvent.click(await screen.findByRole("button", { name: "Type meal" }));
    fireEvent.change(screen.getByLabelText("What did you eat?"), { target: { value: "cream roll" } });
    fireEvent.click(screen.getByRole("button", { name: "Analyse meal" }));

    expect(await screen.findByText("Meal details needed")).toBeInTheDocument();
    expect(screen.queryByText("Meal identified")).not.toBeInTheDocument();
    expect(screen.queryByText("0% AI confidence")).not.toBeInTheDocument();
    expect(screen.queryByText("Estimated nutrition")).not.toBeInTheDocument();
    expect(screen.getByText(/Try a closer photo with the product name visible/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save meal" })).toBeDisabled();
  });
});

describe("Portion-aware meal review", () => {
  it("recalculates an item adjustment without another AI request and preserves original and final quantities on save", async () => {
    api.estimateFoodFromText.mockResolvedValueOnce({
      estimate: {
        foodName: "Chicken rice",
        confidence: 0.92,
        recognitionConfidence: 0.92,
        portionConfidence: 0.7,
        visiblePortionLabel: "regular",
        calories: 260,
        proteinG: 5,
        carbsG: 57,
        fatG: 0.6,
        notes: "Estimated from the visible portions in this photo.",
        analysisVersion: "portion_aware_v1",
        clarificationRequired: false,
        clarification: null,
        portionFallback: false,
        items: [{
          id: "portion-1-rice",
          name: "Rice",
          normalizedName: "cooked white rice",
          preparation: "steamed",
          estimatedQuantity: 200,
          finalQuantity: 200,
          unit: "g",
          foodConfidence: 0.95,
          portionConfidence: 0.72,
          visiblePortionLabel: "regular",
          notes: null,
          nutritionSource: "ai_estimate",
          portionSource: "ai_vision",
          nutritionBasis: {
            amount: 200,
            unit: "g",
            nutrition: { calories: 260, proteinG: 5, carbsG: 57, fatG: 0.6 },
            source: "ai_estimate",
            sourceDetail: "Visible photo estimate"
          },
          nutrition: { calories: 260, proteinG: 5, carbsG: 57, fatG: 0.6 },
          userAdjusted: false
        }]
      },
      allowance: null
    });

    render(<FoodLogClient />);
    fireEvent.click(await screen.findByRole("button", { name: "Type meal" }));
    fireEvent.change(screen.getByLabelText("What did you eat?"), { target: { value: "chicken rice" } });
    fireEvent.click(screen.getByRole("button", { name: "Analyse meal" }));

    expect(await screen.findByText("Estimated portion: Regular")).toBeInTheDocument();
    expect(screen.getAllByText("Estimated from your photo, not measured.").length).toBeGreaterThan(0);
    expect(screen.queryByText(/Food match:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Portion estimate:/i)).not.toBeInTheDocument();
    expect(screen.getByText("~200g")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Owner pilot diagnostics" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Adjust portions" }));
    fireEvent.click(screen.getByRole("button", { name: "Larger" }));

    await waitFor(() => expect(screen.getByLabelText("Rice quantity")).toHaveValue(250));
    expect(screen.getByText("~250g")).toBeInTheDocument();
    expect(api.estimateFoodFromText).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Save meal" }));
    await waitFor(() => expect(api.saveFoodLog).toHaveBeenCalledTimes(1));
    const saved = api.saveFoodLog.mock.calls[0][0];
    expect(saved.calories).toBe(325);
    expect(saved.portionAnalysis.items[0]).toMatchObject({
      estimatedQuantity: 200,
      finalQuantity: 250,
      userAdjusted: true
    });
  });

  it("does not offer generic smaller or larger shortcuts for countable whole-piece foods", async () => {
    api.estimateFoodFromText.mockResolvedValueOnce({
      estimate: {
        foodName: "French Fries",
        confidence: 0.95,
        recognitionConfidence: 0.95,
        portionConfidence: 0.86,
        visiblePortionLabel: "small",
        calories: 155,
        proteinG: 2,
        carbsG: 21,
        fatG: 7,
        notes: "Estimated from the visible portions in this photo.",
        analysisVersion: "portion_aware_v1",
        clarificationRequired: false,
        clarification: null,
        portionFallback: false,
        items: [{
          id: "portion-1-fries",
          name: "French Fries",
          normalizedName: "fried potato fries",
          preparation: "fried",
          estimatedQuantity: 5,
          finalQuantity: 5,
          unit: "piece",
          foodConfidence: 0.95,
          portionConfidence: 0.86,
          visiblePortionLabel: "small",
          notes: null,
          nutritionSource: "ai_estimate",
          portionSource: "ai_vision",
          nutritionBasis: {
            amount: 5,
            unit: "piece",
            nutrition: { calories: 155, proteinG: 2, carbsG: 21, fatG: 7 },
            source: "ai_estimate",
            sourceDetail: "Visible photo estimate"
          },
          nutrition: { calories: 155, proteinG: 2, carbsG: 21, fatG: 7 },
          userAdjusted: false
        }]
      },
      allowance: null
    });

    render(<FoodLogClient />);
    fireEvent.click(await screen.findByRole("button", { name: "Type meal" }));
    fireEvent.change(screen.getByLabelText("What did you eat?"), { target: { value: "five fries" } });
    fireEvent.click(screen.getByRole("button", { name: "Analyse meal" }));

    expect(await screen.findByText("~5 pieces")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Adjust portions" }));

    expect(screen.getByText("Use the quantity field for countable foods so whole pieces stay clear.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Smaller" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Larger" })).not.toBeInTheDocument();
    expect(api.estimateFoodFromText).toHaveBeenCalledTimes(1);
  });

  it("shows source diagnostics only to the verified Platform Owner", async () => {
    api.getMe.mockResolvedValueOnce({
      user: { id: "owner-1", goal_type: "fat_loss", is_platform_owner: true }
    });
    api.estimateFoodFromText.mockResolvedValueOnce({
      estimate: {
        foodName: "Nasi Lemak",
        confidence: 0.94,
        recognitionConfidence: 0.94,
        portionConfidence: 0.7,
        visiblePortionLabel: "regular",
        calories: 390,
        proteinG: 12,
        carbsG: 55,
        fatG: 14,
        notes: "Estimated from the visible portions in this photo.",
        analysisVersion: "portion_aware_v1",
        portionFallback: false,
        items: [{
          id: "portion-1-nasi-lemak",
          name: "Nasi Lemak",
          normalizedName: "nasi lemak",
          estimatedQuantity: 180,
          finalQuantity: 180,
          unit: "g",
          foodConfidence: 0.94,
          portionConfidence: 0.7,
          visiblePortionLabel: "regular",
          nutritionSource: "ai_estimate",
          portionSource: "ai_vision",
          nutritionBasis: {
            amount: 180,
            unit: "g",
            nutrition: { calories: 390, proteinG: 12, carbsG: 55, fatG: 14 },
            source: "ai_estimate",
            sourceDetail: "Visible photo estimate"
          },
          nutrition: { calories: 390, proteinG: 12, carbsG: 55, fatG: 14 },
          userAdjusted: false,
          fallbackReason: "Local match has no compatible verified scalable basis."
        }]
      },
      allowance: null
    });

    render(<FoodLogClient />);
    fireEvent.click(await screen.findByRole("button", { name: "Type meal" }));
    fireEvent.change(screen.getByLabelText("What did you eat?"), { target: { value: "nasi lemak" } });
    fireEvent.click(screen.getByRole("button", { name: "Analyse meal" }));

    const diagnosticsButton = await screen.findByRole("button", { name: "Owner pilot diagnostics" });
    fireEvent.click(diagnosticsButton);

    expect(screen.getByTestId("owner-portion-diagnostics")).toHaveTextContent("Analysis version: portion_aware_v1");
    expect(screen.getByTestId("owner-portion-diagnostics")).toHaveTextContent("AI quantity: 180 g");
    expect(screen.getByTestId("owner-portion-diagnostics")).toHaveTextContent("Scalable database density: Unavailable");
    expect(screen.getByTestId("owner-portion-diagnostics")).toHaveTextContent("AI nutrition fallback: Yes");
  });
});
