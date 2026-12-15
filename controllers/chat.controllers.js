import { GoogleGenAI } from "@google/genai";
import { Book } from "../model/books.model.js";
import { Transaction } from "../model/transactions.model.js";
import { Payment } from "../model/Payment.model.js";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_CHAT_KEY,
});

export const chatWithAI = async (req, res) => {
  try {
    const { message } = req.body;

    if (!message) {
      return res.status(400).json({
        success: false,
        message: "Message is required",
      });
    }

    const userId = req.user._id;

    // Borrowed books
    const borrowedBooks = await Transaction.find({
      user_id: userId,
      returned: false,
    }).populate("book_id");

    // Purchased books
    const purchasedBooks = await Payment.find({
      user_id: userId,
    }).populate("book_id");

    // Library books
    const availableBooks = await Book.find({})
      .select("name genre price")
      .limit(50);

    const borrowedList =
      borrowedBooks.length > 0
        ? borrowedBooks
            .map((item) => item.book_id?.name)
            .filter(Boolean)
            .join(", ")
        : "No borrowed books";

    const purchasedList =
      purchasedBooks.length > 0
        ? purchasedBooks
            .map((item) => item.book_id?.name)
            .filter(Boolean)
            .join(", ")
        : "No purchased books";

    const availableList =
      availableBooks.length > 0
        ? availableBooks
            .map(
              (book) =>
                `${book.name} | Genre: ${book.genre} | Price: ₹${book.price}`,
            )
            .join("\n")
        : "No books available";

    const prompt = `
You are Libraverse AI Assistant.

Current User:
${req.user.fullname}

Borrowed Books:
${borrowedList}

Purchased Books:
${purchasedList}

Available Library Books:
${availableList}

User Question:
${message}

Instructions:
1. Recommend only books available in the library.
2. Use the user's borrowing and purchase history.
3. If asked about borrowed books, answer using Borrowed Books.
4. If asked about purchased books, answer using Purchased Books.
5. Do not invent books that are not in Available Library Books.
6. Always format recommendations as a numbered list.
7. Put each recommendation on a new line.
8. Explain each recommendation in 1-2 lines.
9. Use markdown formatting.
10. Example format:

1. Book Name
   - Reason for recommendation

2. Book Name
   - Reason for recommendation

3. Book Name
   - Reason for recommendation
`;

    console.log("Question:", message);
    console.log("Borrowed:", borrowedList);
    console.log("Purchased:", purchasedList);

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt, // ✅ THIS WAS THE BUG
    });

    console.log("Gemini Response:", response.text);

    return res.status(200).json({
      success: true,
      reply: response.text,
    });
  } catch (error) {
    console.error("Chatbot Error:", error);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
