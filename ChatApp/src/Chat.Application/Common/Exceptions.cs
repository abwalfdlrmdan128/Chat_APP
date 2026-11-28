namespace Chat.Application.Common;

public abstract class AppException(string message, int statusCode) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
}

public class BadRequestException(string message) : AppException(message, 400);
public class UnauthorizedException(string message) : AppException(message, 401);
public class ForbiddenException(string message) : AppException(message, 403);
public class NotFoundException(string message) : AppException(message, 404);
public class ConflictException(string message) : AppException(message, 409);

/// <summary>Thrown by the unit of work when a unique index is violated (e.g. duplicate private chat or duplicate ClientMessageId).</summary>
public class DuplicateKeyException(string message) : ConflictException(message);

public class AppValidationException(IDictionary<string, string[]> errors) : AppException("One or more validation errors occurred.", 400)
{
    public IDictionary<string, string[]> Errors { get; } = errors;
}
