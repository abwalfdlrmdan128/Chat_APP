namespace Chat.Domain.Enums;

public enum ConversationRole { Member = 0, Admin = 1 }

public enum MessageType { Text = 0, Image = 1, Video = 2, Audio = 3, Document = 4 }

/// <summary>Sent = persisted on server. Delivered = every recipient's client acknowledged receipt. Read = every recipient opened it.</summary>
public enum MessageStatus { Sent = 0, Delivered = 1, Read = 2 }
