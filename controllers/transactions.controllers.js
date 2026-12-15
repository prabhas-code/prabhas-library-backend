import { Transaction } from "../model/transactions.model.js";
import User from "../model/users.model.js";
import { Book } from "../model/books.model.js";
import {
  sendBorrowedBookEmail,
  sendPurchasedBookEmail,
  sendReturnedBookEmail,
} from "../utils/brevoEmail.js";

// ================================================================
// 📘 Borrow Book Controller
// ================================================================
const borrowBook = async (req, res) => {
  try {
    const { user_id, book_id } = req.body;
    const user = await User.findById(user_id);
    if (!user) return res.status(404).json({ message: "User not found" });

    const book = await Book.findById(book_id).populate("author", "fullname");
    if (!book) return res.status(404).json({ message: "Book not found" });
    if (book.availableCopies < 1)
      return res.status(400).json({ message: "No copies available" });

    const existing = await Transaction.findOne({
      user_id,
      book_id,
      returned: false,
    });
    if (existing)
      return res
        .status(409)
        .json({ message: "You already borrowed this book." });

    const issuedAt = new Date();
    const returnAt = new Date();
    returnAt.setDate(issuedAt.getDate() + 15);

    const transaction = await Transaction.create({
      user_id,
      book_id,
      issuedAt,
      returnAt,
      returned: false,
    });

    book.availableCopies -= 1;
    await book.save();

    const populated = await Transaction.findById(transaction._id)
      .populate("user_id", "fullname email")
      .populate({
        path: "book_id",
        select: "name genre price author description",
        populate: { path: "author", select: "fullname" },
      });

    console.info("[Borrow] Database updates complete; sending notification");
    const emailNotification = await sendBorrowedBookEmail({
      to: req.user.email,
      name: req.user.fullname,
      bookTitle: book.name,
      borrowedAt: issuedAt,
      returnAt,
    });

    res.status(201).json({
      message: "Book borrowed successfully 📚",
      transaction: populated,
      emailNotification,
    });
  } catch (error) {
    console.error("Error processing borrow:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// ================================================================
// 📗 Return Book Controller
// ================================================================
const returnBook = async (req, res) => {
  try {
    const { transaction_id } = req.body;
    const transaction = await Transaction.findById(transaction_id)
      .populate("user_id", "fullname email")
      .populate("book_id", "name");

    if (!transaction)
      return res.status(404).json({ message: "Transaction not found" });
    if (transaction.returned)
      return res.status(400).json({ message: "Book already returned" });

    transaction.returned = true;
    transaction.returnedAt = new Date();
    await transaction.save();

    const book = await Book.findById(transaction.book_id._id);
    if (book) {
      book.availableCopies += 1;
      await book.save();
    }

    console.info("[Return] Database updates complete; sending notification");
    const emailNotification = await sendReturnedBookEmail({
      to: req.user.email,
      name: req.user.fullname,
      bookTitle: transaction.book_id.name,
      returnedAt: transaction.returnedAt,
    });

    res.status(200).json({
      message: "Book returned successfully ✅",
      transaction,
      emailNotification,
    });
  } catch (error) {
    console.error("Error processing return:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// ================================================================
// 💰 Direct purchase controller
// ================================================================
const buyBook = async (req, res) => {
  try {
    const { user_id, book_id } = req.body;

    const user = await User.findById(user_id);
    if (!user) return res.status(404).json({ message: "User not found" });

    const book = await Book.findById(book_id).populate("author");
    if (!book) return res.status(404).json({ message: "Book not found" });

    const author = await User.findById(book.author._id);
    if (!author) return res.status(404).json({ message: "Author not found" });

    author.earnings += book.price;
    await author.save();

    if (book.availableCopies > 0) {
      book.availableCopies -= 1;
      await book.save();
    }

    await sendPurchasedBookEmail({
      to: req.user.email,
      name: req.user.fullname,
      bookTitle: book.name,
      purchasedAt: new Date(),
      amount: book.price,
      currency: "INR",
    });

    res.status(200).json({
      message: `Book purchased successfully ✅`,
      purchasedBook: {
        name: book.name,
        price: book.price,
        author: author.fullname,
      },
      authorEarnings: author.earnings,
    });
  } catch (error) {
    console.error("Error processing book purchase:", error);
    res.status(500).json({ message: "Something went wrong while buying book" });
  }
};

export { borrowBook, returnBook, buyBook };
