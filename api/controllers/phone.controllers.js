import { Vonage } from '@vonage/server-sdk';

// Store OTPs temporarily (in production, use Redis or database)
const otpStore = new Map();
const rateLimitStore = new Map();

export const sendOTP = async (req, res, next) => {
  try {
    const { phone } = req.body;
    
    // Check rate limiting (max 3 requests per 10 minutes)
    const rateLimit = rateLimitStore.get(phone) || { count: 0, resetTime: Date.now() + 10 * 60 * 1000 };
    
    if (Date.now() < rateLimit.resetTime && rateLimit.count >= 3) {
      return res.status(429).json({ message: 'Too many requests. Try again later.' });
    }
    
    if (Date.now() >= rateLimit.resetTime) {
      rateLimit.count = 0;
      rateLimit.resetTime = Date.now() + 10 * 60 * 1000;
    }
    
    // Check if OTP was sent recently (2 minutes cooldown)
    const existingOtp = otpStore.get(phone);
    if (existingOtp && (Date.now() - existingOtp.sentAt) < 2 * 60 * 1000) {
      const remainingTime = Math.ceil((2 * 60 * 1000 - (Date.now() - existingOtp.sentAt)) / 1000);
      return res.status(400).json({ message: `Please wait ${remainingTime} seconds before requesting again` });
    }
    
    const vonage = new Vonage({
      apiKey: process.env.VONAGE_API_KEY,
      apiSecret: process.env.VONAGE_API_SECRET
    });
    
    // Generate 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    
    // Store OTP with expiry (5 minutes) and sent timestamp
    otpStore.set(phone, {
      otp,
      expires: Date.now() + 5 * 60 * 1000,
      sentAt: Date.now()
    });
    
    // Update rate limit
    rateLimit.count++;
    rateLimitStore.set(phone, rateLimit);

    await vonage.sms.send({
      to: phone,
      from: "VonageAPI",
      text: `Your verification code is: ${otp}`
    });

    res.status(200).json({ message: 'OTP sent successfully' });
  } catch (error) {
    console.log(error)
    next(error);
  }
};

export const verifyOTP = async (req, res, next) => {
  try {
    const { phone, otp } = req.body;
    
    const storedData = otpStore.get(phone);
    
    if (!storedData) {
      return res.status(400).json({ message: 'OTP not found or expired' });
    }
    
    if (Date.now() > storedData.expires) {
      otpStore.delete(phone);
      return res.status(400).json({ message: 'OTP expired' });
    }
    
    if (storedData.otp !== otp) {
      return res.status(400).json({ message: 'Invalid OTP' });
    }
    
    // OTP verified successfully
    otpStore.delete(phone);
    res.status(200).json({ message: 'Phone verified successfully' });
  } catch (error) {
    next(error);
  }
};