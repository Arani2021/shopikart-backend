const Razorpay = require('razorpay');
const crypto = require('crypto');
const Order = require('../models/order');
const User = require('../models/User');

// Validate Razorpay keys
if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
  console.warn('⚠️ Warning: Razorpay keys not found in environment variables');
  console.warn('Add RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to your .env file');
}

// Initialize Razorpay instance
const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// Create Razorpay order
const createRazorpayOrder = async (req, res) => {
  try {
    const { orderId, amount } = req.body;

    if (!orderId || !amount) {
      return res.status(400).json({ message: 'Order ID and amount are required' });
    }

    // Verify order exists
    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    // Verify amount matches
    if (Math.round(order.totalPrice) !== Math.round(amount)) {
      return res.status(400).json({ message: 'Amount mismatch' });
    }

    // Create Razorpay order
    const razorpayOrder = await razorpay.orders.create({
      amount: Math.round(amount * 100), // Amount in paise (smallest unit)
      currency: 'INR',
      receipt: `receipt_${orderId}`,
      notes: {
        orderId: orderId,
        userEmail: order.user ? order.user.email : order.guestEmail,
      },
    });

    res.json({
      success: true,
      razorpayOrderId: razorpayOrder.id,
      amount: amount,
      currency: 'INR',
      keyId: process.env.RAZORPAY_KEY_ID,
      orderId: orderId,
    });
  } catch (error) {
    console.error('Error creating Razorpay order:', error);
    res.status(500).json({ message: error.message || 'Failed to create payment order' });
  }
};

// Send payment confirmation email
const sendPaymentConfirmationEmail = async (user, order, paymentId) => {
  try {
    const nodemailer = require('nodemailer');
    const transporter = nodemailer.createTransport({
      service: process.env.MAIL_SERVICE || 'gmail',
      auth: {
        user: process.env.MAIL_USER,
        pass: process.env.MAIL_PASS,
      },
    });

    // Map payment method for display
    const paymentMethodMap = {
      'razorpay': 'Online Payment',
      'upi': 'UPI',
      'card': 'Credit/Debit Card',
      'netbanking': 'Net Banking',
      'wallet': 'Digital Wallet',
      'cod': 'Cash on Delivery',
    };
    const paymentMethodDisplay = paymentMethodMap[order.paymentMethod] || order.paymentMethod;

    // Format items for email
    const itemsHtml = order.orderItems.map(item => 
      `<tr>
        <td style="padding: 10px; border-bottom: 1px solid #ddd;">${item.name}</td>
        <td style="padding: 10px; border-bottom: 1px solid #ddd; text-align: center;">${item.qty}</td>
        <td style="padding: 10px; border-bottom: 1px solid #ddd; text-align: right;">₹${item.price.toFixed(2)}</td>
      </tr>`
    ).join('');

    const mailOptions = {
      from: process.env.MAIL_USER,
      to: user.email,
      subject: 'Payment Confirmation - ShopiKart',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
          <h2 style="color: #10b981; border-bottom: 2px solid #10b981; padding-bottom: 10px;">✓ Payment Successful</h2>
          <p>Hi ${user.name},</p>
          <p>Your payment has been received and processed successfully! 🎉</p>
          
          <div style="background-color: white; padding: 15px; border-radius: 5px; margin: 20px 0;">
            <h3 style="color: #333; margin-top: 0;">Payment Details</h3>
            <table style="width: 100%; font-size: 14px;">
              <tr>
                <td style="padding: 8px 0;"><strong>Order ID:</strong></td>
                <td style="padding: 8px 0;">${order._id}</td>
              </tr>
              <tr style="background-color: #f5f5f5;">
                <td style="padding: 8px 10px;"><strong>Payment ID:</strong></td>
                <td style="padding: 8px 10px; font-family: monospace;">${paymentId}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0;"><strong>Payment Method:</strong></td>
                <td style="padding: 8px 0; font-weight: bold; color: #667eea;">${paymentMethodDisplay}</td>
              </tr>
              <tr style="background-color: #f5f5f5;">
                <td style="padding: 8px 10px;"><strong>Payment Status:</strong></td>
                <td style="padding: 8px 10px;"><span style="background-color: #10b981; color: white; padding: 4px 8px; border-radius: 3px; font-weight: bold;">✓ PAID</span></td>
              </tr>
              <tr>
                <td style="padding: 8px 0;"><strong>Payment Date & Time:</strong></td>
                <td style="padding: 8px 0;">${new Date().toLocaleString('en-IN')}</td>
              </tr>
            </table>
          </div>

          <h3>Order Items:</h3>
          <table style="width: 100%; border-collapse: collapse; background-color: white;">
            <thead>
              <tr style="background-color: #667eea; color: white;">
                <th style="padding: 12px; text-align: left;">Product</th>
                <th style="padding: 12px; text-align: center;">Quantity</th>
                <th style="padding: 12px; text-align: right;">Price</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml}
            </tbody>
          </table>

          <div style="background-color: white; padding: 15px; border-radius: 5px; margin: 20px 0; text-align: right;">
            <h3 style="color: #333; margin: 0 0 10px 0;">Amount Summary</h3>
            <table style="width: 100%; font-size: 14px;">
              <tr>
                <td style="padding: 5px 0;">Subtotal:</td>
                <td style="padding: 5px 0; text-align: right;">₹${(order.subtotal || 0).toFixed(2)}</td>
              </tr>
              ${order.tax > 0 ? `<tr style="background-color: #f5f5f5;"><td style="padding: 5px 10px;">Tax:</td><td style="padding: 5px 10px; text-align: right;">₹${order.tax.toFixed(2)}</td></tr>` : ''}
              ${order.shippingCharge > 0 ? `<tr><td style="padding: 5px 0;">Shipping:</td><td style="padding: 5px 0; text-align: right;">₹${order.shippingCharge.toFixed(2)}</td></tr>` : ''}
              ${order.couponDiscount > 0 ? `<tr style="background-color: #f5f5f5;"><td style="padding: 5px 10px;"><span style="color: #10b981;">Discount:</span></td><td style="padding: 5px 10px; text-align: right; color: #10b981;">-₹${order.couponDiscount.toFixed(2)}</td></tr>` : ''}
              <tr style="border-top: 2px solid #10b981;">
                <td style="padding: 10px 0; font-weight: bold; font-size: 16px;">Amount Paid:</td>
                <td style="padding: 10px 0; font-weight: bold; font-size: 16px; text-align: right; color: #10b981;">₹${order.totalPrice.toFixed(2)}</td>
              </tr>
            </table>
          </div>

          <div style="background-color: #e0f2fe; padding: 15px; border-radius: 5px; margin: 20px 0; border-left: 4px solid #0284c7;">
            <p style="margin: 0; color: #0c4a6e;"><strong>📦 What's Next?</strong></p>
            <p style="margin: 5px 0 0 0; color: #0c4a6e; font-size: 13px;">Your order is being processed and will be shipped soon. You'll receive tracking information via email.</p>
          </div>

          <p style="margin-top: 30px; color: #666; font-size: 12px; text-align: center;">
            Thank you for shopping with ShopiKart! 🛒<br>
            If you have any questions, please don't hesitate to contact us.
          </p>
        </div>
      `,
    };

    await transporter.sendMail(mailOptions);
    console.log(`Payment confirmation email sent to ${user.email}`);
  } catch (emailError) {
    console.error('Payment confirmation email error:', emailError);
    // Don't fail the payment if email sending fails
  }
};

// Verify payment and update order
const verifyPayment = async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, orderId } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !orderId) {
      return res.status(400).json({ 
        success: false,
        message: 'Missing payment verification data' 
      });
    }

    // Generate signature for verification
    const body = `${razorpay_order_id}|${razorpay_payment_id}`;
    const expectedSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(body)
      .digest('hex');

    // Verify signature
    if (expectedSignature !== razorpay_signature) {
      return res.status(400).json({ 
        success: false,
        message: 'Payment verification failed' 
      });
    }

    // Update order as paid
    const order = await Order.findByIdAndUpdate(
      orderId,
      {
        isPaid: true,
        paidAt: new Date(),
        status: 'processing',
        paymentMethod: 'razorpay',
      },
      { new: true }
    ).populate('user');

    if (!order) {
      return res.status(404).json({ 
        success: false,
        message: 'Order not found' 
      });
    }

    // Get user details
    const user = order.user || await User.findById(order.user);
    
    // Send payment confirmation email
    if (user && user.email) {
      await sendPaymentConfirmationEmail(user, order, razorpay_payment_id);
    }

    // Clear user cart if authenticated
    if (order.user) {
      await User.findByIdAndUpdate(
        order.user,
        { cart: [] },
        { new: true }
      );
    }

    res.json({
      success: true,
      message: 'Payment verified successfully',
      orderId: order._id,
    });
  } catch (error) {
    console.error('Error verifying payment:', error);
    res.status(500).json({ 
      success: false,
      message: error.message || 'Payment verification failed' 
    });
  }
};

// Get payment status
const getPaymentStatus = async (req, res) => {
  try {
    const { orderId } = req.params;

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    res.json({
      orderId: order._id,
      isPaid: order.isPaid,
      paymentMethod: order.paymentMethod,
      totalPrice: order.totalPrice,
      status: order.status,
    });
  } catch (error) {
    console.error('Error getting payment status:', error);
    res.status(500).json({ message: error.message || 'Failed to get payment status' });
  }
};

// Send refund confirmation email
const sendRefundConfirmationEmail = async (user, order, refundId, refundAmount) => {
  try {
    const nodemailer = require('nodemailer');
    const transporter = nodemailer.createTransport({
      service: process.env.MAIL_SERVICE || 'gmail',
      auth: {
        user: process.env.MAIL_USER,
        pass: process.env.MAIL_PASS,
      },
    });

    const mailOptions = {
      from: process.env.MAIL_USER,
      to: user.email,
      subject: 'Refund Confirmation - ShopiKart',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
          <h2 style="color: #0284c7; border-bottom: 2px solid #0284c7; padding-bottom: 10px;">💰 Refund Processed</h2>
          <p>Hi ${user.name},</p>
          <p>Your refund has been successfully processed and initiated.</p>
          
          <div style="background-color: white; padding: 15px; border-radius: 5px; margin: 20px 0;">
            <h3 style="color: #333; margin-top: 0;">Refund Details</h3>
            <table style="width: 100%; font-size: 14px;">
              <tr>
                <td style="padding: 8px 0;"><strong>Order ID:</strong></td>
                <td style="padding: 8px 0;">${order._id}</td>
              </tr>
              <tr style="background-color: #f5f5f5;">
                <td style="padding: 8px 10px;"><strong>Refund ID:</strong></td>
                <td style="padding: 8px 10px; font-family: monospace;">${refundId}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0;"><strong>Refund Amount:</strong></td>
                <td style="padding: 8px 0; font-weight: bold; color: #0284c7;">₹${refundAmount.toFixed(2)}</td>
              </tr>
              <tr style="background-color: #f5f5f5;">
                <td style="padding: 8px 10px;"><strong>Processing Date:</strong></td>
                <td style="padding: 8px 10px;">${new Date().toLocaleString('en-IN')}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0;"><strong>Refund Status:</strong></td>
                <td style="padding: 8px 0;"><span style="background-color: #0284c7; color: white; padding: 4px 8px; border-radius: 3px; font-weight: bold;">Processing</span></td>
              </tr>
            </table>
          </div>

          <div style="background-color: #dbeafe; padding: 15px; border-radius: 5px; margin: 20px 0; border-left: 4px solid #0284c7;">
            <p style="margin: 0; color: #0c4a6e;"><strong>ℹ️ Timeline</strong></p>
            <p style="margin: 5px 0 0 0; color: #0c4a6e; font-size: 13px;">The refund will be credited back to your original payment method within 5-7 business days.</p>
          </div>

          <p style="margin-top: 30px; color: #666; font-size: 12px; text-align: center;">
            Thank you for your understanding. If you have any questions, please contact our support team.
          </p>
        </div>
      `,
    };

    await transporter.sendMail(mailOptions);
    console.log(`Refund confirmation email sent to ${user.email}`);
  } catch (emailError) {
    console.error('Refund confirmation email error:', emailError);
    // Don't fail the refund if email sending fails
  }
};

// Refund payment
const refundPayment = async (req, res) => {
  try {
    const { orderId, paymentId, amount } = req.body;

    if (!paymentId || !amount) {
      return res.status(400).json({ message: 'Payment ID and amount are required' });
    }

    // Verify order exists and user is authorized
    const order = await Order.findById(orderId).populate('user');
    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    if (order.user && order.user._id.toString() !== req.user._id.toString() && !req.user.isAdmin) {
      return res.status(403).json({ message: 'Not authorized to refund this order' });
    }

    // Create refund through Razorpay
    const refund = await razorpay.payments.refund(paymentId, {
      amount: Math.round(amount * 100), // Amount in paise
      notes: {
        orderId: orderId,
        refundReason: 'Cancellation/Return',
      },
    });

    // Update order status
    await Order.findByIdAndUpdate(
      orderId,
      {
        status: 'cancelled',
        isPaid: false,
      }
    );

    // Send refund confirmation email
    if (order.user && order.user.email) {
      await sendRefundConfirmationEmail(order.user, order, refund.id, amount);
    }

    res.json({
      success: true,
      message: 'Refund processed successfully',
      refundId: refund.id,
    });
  } catch (error) {
    console.error('Error refunding payment:', error);
    res.status(500).json({ message: error.message || 'Refund failed' });
  }
};

module.exports = {
  createRazorpayOrder,
  verifyPayment,
  getPaymentStatus,
  refundPayment,
};
